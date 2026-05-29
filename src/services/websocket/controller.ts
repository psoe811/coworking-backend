import { Server } from 'http';
import { WebSocketServer } from 'ws';
import { setupWSConnection, setPersistence } from 'y-websocket/bin/utils';
import { redis, subscriber } from '../../config/redis';
import { db } from '../../config/db';
import { validateToken } from '../../middleware/auth';
import * as Y from 'yjs';
import { createVersion, pruneAutoVersions } from '../history/history.service';

const sessionConnections = new Map<string, Set<any>>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

const DEBOUNCE_MS = 5000;
const REDIS_SNAPSHOT_TTL = 60 * 60 * 24; // 24 Stunden

// ── Horizontale Skalierung: Redis Pub/Sub ────────────────
// Einmaliger Handler: leitet eingehende Pub/Sub-Nachrichten an lokale WebSocket-Clients weiter.
// Jede Server-Instanz empfängt so Broadcasts anderer Instanzen für ihre lokalen Clients.
subscriber.on('message', (channel: string, message: string) => {
  const match = channel.match(/^session:(.+):events$/);
  if (!match) return;
  const sessionId = match[1];
  const connections = sessionConnections.get(sessionId);
  if (!connections) return;
  connections.forEach((ws) => {
    if (ws.readyState === ws.OPEN) ws.send(message);
  });
});

// ── M6 — Persistenz einrichten ──────────────────────────
setPersistence({
  provider: null,

  // Dokument laden: erst Redis (< 1ms), dann PostgreSQL als Fallback
  bindState: async (sessionId: string, ydoc: Y.Doc) => {
    try {
      const cached = await redis.getBuffer(`session:${sessionId}:snapshot`);
      if (cached) {
        Y.applyUpdate(ydoc, cached);
        console.log(`[M6] Snapshot aus Redis geladen: ${sessionId} ✅`);
      } else {
        // Fallback: PostgreSQL (z.B. nach Server-Neustart wenn Redis leer ist)
        const result = await db.query(
          `SELECT content_snapshot FROM documents WHERE session_id = $1`,
          [sessionId]
        );
        if (result.rows[0]?.content_snapshot) {
          const snapshot: Buffer = result.rows[0].content_snapshot;
          Y.applyUpdate(ydoc, snapshot);
          // Für den nächsten Reconnect in Redis cachen
          await redis.set(`session:${sessionId}:snapshot`, snapshot, 'EX', REDIS_SNAPSHOT_TTL);
          console.log(`[M6] Snapshot aus PostgreSQL geladen + in Redis gecacht: ${sessionId} ✅`);
        } else {
          console.log(`[M6] Kein Snapshot: ${sessionId} → neues Dokument`);
        }
      }
    } catch (err) {
      console.error(`[M6] Laden Fehler:`, err);
    }

    // Debounce: erst 5s (DEBOUNCE_MS) nach der letzten Änderung speichern.
    // Solange jemand tippt, wird der Timer zurückgesetzt → 1 Write statt 1 pro Tastendruck.
    ydoc.on('update', () => {
      const existing = saveTimers.get(sessionId);
      if (existing) clearTimeout(existing);

      const timer = setTimeout(async () => {
        try {
          const snapshot = Buffer.from(Y.encodeStateAsUpdate(ydoc));
          await Promise.all([
            redis.set(`session:${sessionId}:snapshot`, snapshot, 'EX', REDIS_SNAPSHOT_TTL),
            db.query(
              `UPDATE documents
               SET content_snapshot = $1,
                   updated_at       = NOW()
               WHERE session_id = $2`,
              [snapshot, sessionId]
            ),
          ]);
          console.log(`[M6] Debounce-Snapshot gespeichert: ${sessionId} ✅`);
        } catch (err) {
          console.error(`[M6] Debounce-Snapshot Fehler:`, err);
        } finally {
          saveTimers.delete(sessionId);
        }
      }, DEBOUNCE_MS);

      saveTimers.set(sessionId, timer);
    });
  },

  // Letzter Snapshot wenn die letzte Verbindung einer Session getrennt wird
  writeState: async (sessionId: string, ydoc: Y.Doc) => {
    try {
      const snapshot = Buffer.from(Y.encodeStateAsUpdate(ydoc));
      await Promise.all([
        redis.set(`session:${sessionId}:snapshot`, snapshot, 'EX', REDIS_SNAPSHOT_TTL),
        db.query(
          `INSERT INTO documents (session_id, content_snapshot, version, updated_at)
           VALUES ($2, $1, 1, NOW())
           ON CONFLICT (session_id) DO UPDATE
             SET content_snapshot = $1,
                 version          = documents.version + 1,
                 updated_at       = NOW()`,
          [snapshot, sessionId]
        ),
      ]);
      console.log(`[M6] Finaler Snapshot gespeichert: ${sessionId} ✅`);
    } catch (err) {
      console.error(`[M6] Speichern Fehler:`, err);
    }

    // M7: Automatische Versionierung beim Disconnect des letzten Nutzers.
    // 'system' als Autor, weil writeState server-seitig ausgelöst wird.
    try {
      const textContent = ydoc.getText('content').toString();
      await createVersion(sessionId, textContent, 'system');
      await pruneAutoVersions(sessionId);
      console.log(`[M7] Historien-Eintrag erstellt + bereinigt: ${sessionId} ✅`);
    } catch (err) {
      console.error(`[M7] Historien-Eintrag Fehler:`, err);
    }
  },
});

export function setupWebSocketServer(server: Server): void {
  const wss = new WebSocketServer({ noServer: true });

  // ── M5 Fix — Validierung im upgrade Event ────────────
  server.on('upgrade', async (request, socket, head) => {
    if (!request.url?.startsWith('/sync/')) {
      socket.destroy();
      return;
    }

    const sessionId = request.url.replace(/\/sync\/([^?]*).*/, '$1');
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidRegex.test(sessionId)) {
      console.log(`[WS] Ungültige Session-ID: ${sessionId} → abgelehnt!`);
      socket.destroy();
      return;
    }

    try {
      const result = await db.query(
        'SELECT id FROM sessions WHERE id = $1',
        [sessionId]
      );
      if (result.rows.length === 0) {
        console.log(`[WS] Session nicht gefunden: ${sessionId} → abgelehnt!`);
        socket.destroy();
        return;
      }
    } catch {
      socket.destroy();
      return;
    }

    // ── M12 — Token-Validierung (aktiviert wenn AUTH_SERVICE_URL gesetzt) ──────
    const serviceUrl = process.env.AUTH_SERVICE_URL;
    if (serviceUrl) {
      const urlParams = new URL(request.url, 'http://localhost');
      const token = urlParams.searchParams.get('token');
      if (!token) {
        socket.destroy();
        return;
      }
      const user = await validateToken(token, serviceUrl);
      if (!user) {
        socket.destroy();
        return;
      }
      (request as typeof request & { authUserId?: string; authUserName?: string }).authUserId = user.id;
      (request as typeof request & { authUserName?: string }).authUserName = user.name;
    }

    // Session-ID einmal extrahiert — für den connection-Handler weitergeben
    (request as typeof request & { sessionId?: string }).sessionId = sessionId;

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws, request) => {
    const augmented = request as typeof request & { authUserId?: string; sessionId?: string };
    const sessionId = augmented.sessionId ?? 'unknown';
    const authRequest = request as typeof request & { authUserId?: string };
    const userId = authRequest.authUserId ?? 'dev-user';

    console.log(`[WS] connect | session: ${sessionId} | user: ${userId}`);

    const isFirstLocalConnection = !sessionConnections.has(sessionId);
    if (isFirstLocalConnection) {
      sessionConnections.set(sessionId, new Set());
      // Erste lokale Verbindung für diese Session: Pub/Sub-Kanal abonnieren
      subscriber.subscribe(`session:${sessionId}:events`)
        .catch((err) => console.error(`[Pub/Sub] Subscribe Fehler:`, err));
    }
    sessionConnections.get(sessionId)?.add(ws);

    redis.sadd(`session:${sessionId}:users`, userId)
      .then(() => console.log(`[Redis] SADD session:${sessionId}:users ${userId} ✅`))
      .catch((err) => console.error(`[Redis] SADD Fehler:`, err));

    setupWSConnection(ws, request, { docName: sessionId, gc: true });

    ws.on('close', () => {
      // Laufenden Debounce-Timer canceln damit kein Write nach Disconnect passiert
      const pendingTimer = saveTimers.get(sessionId);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        saveTimers.delete(sessionId);
      }

      sessionConnections.get(sessionId)?.delete(ws);
      if (sessionConnections.get(sessionId)?.size === 0) {
        sessionConnections.delete(sessionId);
        // Letzte lokale Verbindung weg: Pub/Sub-Kanal abbestellen
        subscriber.unsubscribe(`session:${sessionId}:events`)
          .catch((err) => console.error(`[Pub/Sub] Unsubscribe Fehler:`, err));
      }
      console.log(`[WS] disconnect | session: ${sessionId} | user: ${userId}`);
      redis.srem(`session:${sessionId}:users`, userId)
        .then(() => console.log(`[Redis] SREM session:${sessionId}:users ${userId} ✅`))
        .catch((err) => console.error(`[Redis] SREM Fehler:`, err));
    });
  });
}

export function broadcastToSession(sessionId: string, data: unknown): void {
  redis.publish(`session:${sessionId}:events`, JSON.stringify(data))
    .catch((err) => console.error(`[Pub/Sub] Publish Fehler:`, err));
}
