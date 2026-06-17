import { Server } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { setupWSConnection, setPersistence, docs as yjsDocs } from 'y-websocket/bin/utils';
import { redis, subscriber } from '../../config/redis';
import { db } from '../../config/db';
import { validateToken } from '../../middleware/auth';
import { checkSessionMembership, getSessionRole, SessionRole } from '../../middleware/authorization';
import { setupReadonlyConnection } from './readonly';
import { logger } from '../../config/logger';
import * as Y from 'yjs';
import { createVersion, pruneAutoVersions } from '../history/history.service';
import { onTextChange, onAwareness, resetSession, User } from '../collaboration/changeTracker';
import { recordParticipants } from '../participants/participants.service';
import { appendChangeLog } from '../changelog/changelog.service';
import { notifyConflict } from '../notifications/notification.service';
import { UUID_REGEX } from '../../utils/validation';

const sessionConnections = new Map<string, Set<WebSocket>>();
// Verbindung (Yjs-Transaktions-origin) → userId, damit die Awareness den Auslöser einer Änderung kennt.
const connUsers = new Map<unknown, string>();

// A2 — Drosselung der Konflikt-Benachrichtigungen pro (Session,Opfer).
const CONFLICT_NOTIFY_THROTTLE_MS = Number(process.env.CONFLICT_NOTIFY_MS ?? 30_000);
const conflictNotifyAt = new Map<string, number>();

// A1 — lokale Präsenz: ist dieser Nutzer aktuell mit der Session verbunden? (für die „aktiv"-Filterung)
function isUserActive(sessionId: string, userId: string): boolean {
  const conns = sessionConnections.get(sessionId);
  if (!conns) return false;
  for (const c of conns) if (connUsers.get(c) === userId) return true;
  return false;
}

// A2 — Konflikt dauerhaft an das Opfer melden (gedrosselt, defensiv).
function notifyConflictThrottled(sessionId: string, victimUserId: string | undefined): void {
  if (!victimUserId) return;
  const key = `${sessionId}:${victimUserId}`;
  const last = conflictNotifyAt.get(key) ?? 0;
  if (Date.now() - last < CONFLICT_NOTIFY_THROTTLE_MS) return;
  conflictNotifyAt.set(key, Date.now());
  void notifyConflict(victimUserId, sessionId);
}

// Autor-Auflösung für Schicht 2: Yjs-ClientID → echter Nutzer (aus der Awareness), sonst die ClientID als Fallback.
function authorOf(ydoc: Y.Doc, yjsClientId: number): User {
  const aw = (ydoc as unknown as { awareness?: { getStates?: () => Map<number, { user?: { id?: string; name?: string } }> } }).awareness;
  const user = aw?.getStates?.().get(yjsClientId)?.user;
  return user?.id ? { userId: String(user.id), name: user.name } : { userId: String(yjsClientId) };
}
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
let wss: WebSocketServer | null = null;

const DEBOUNCE_MS = 5000;
const REDIS_SNAPSHOT_TTL = 60 * 60 * 24; // 24 Stunden

// Präsenzverwaltung (M22): TTL in Sekunden, Heartbeat-Intervall in Millisekunden.
// Invariante: HEARTBEAT_INTERVAL < (PRESENCE_TTL * 1000) / 2
const PRESENCE_TTL = 30;
const HEARTBEAT_INTERVAL = 10_000;

// N3 — WebSocket-Abuse-Schutz (env-konfigurierbar): Verbindungslimit pro Nutzer + max. Frame-Größe.
const WS_MAX_CONN_PER_USER = Number(process.env.WS_MAX_CONN_PER_USER ?? 20);
const WS_MAX_PAYLOAD = Number(process.env.WS_MAX_PAYLOAD ?? 5 * 1024 * 1024); // 5 MB
const userConnections = new Map<string, number>();

// N6 — Save-Listener-Tracking ohne Monkey-Patch am Y.Doc (GC-freundlich via WeakSet).
const docsWithSaveListener = new WeakSet<Y.Doc>();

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
        logger.info({ sessionId }, '[M6] Snapshot aus Redis geladen');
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
          logger.info({ sessionId }, '[M6] Snapshot aus PostgreSQL geladen + gecacht');
        } else {
          logger.info({ sessionId }, '[M6] Kein Snapshot — neues Dokument');
        }
      }
    } catch (err) {
      logger.error({ err, sessionId }, '[M6] Laden Fehler');
    }

    // Debounce: erst 5s (DEBOUNCE_MS) nach der letzten Änderung speichern.
    // Solange jemand tippt, wird der Timer zurückgesetzt → 1 Write statt 1 pro Tastendruck.
    // PERF: Guard — verhindert mehrfache Listener falls bindState für dieselbe ydoc-Instanz
    // mehrfach aufgerufen wird (z.B. bei parallelen Verbindungen).
    if (docsWithSaveListener.has(ydoc)) return;
    docsWithSaveListener.add(ydoc);

    // Change/Conflict-Awareness (Schicht 2) — Regel B+C über den Text-Delta, Regel A über die Awareness.
    // Vollständig defensiv: Awareness darf den Sync/Save niemals stören.
    ydoc.getText('content').observe((event) => {
      try {
        const ctx = {
          actorUserId: connUsers.get(event.transaction.origin) ?? null,
          authorOf: (c: number) => authorOf(ydoc, c),
          isActive: (uid: string) => isUserActive(sessionId, uid), // A1: nur aktive Opfer flaggen
        };
        for (const ev of onTextChange(sessionId, event, ctx)) {
          broadcastToSession(sessionId, ev);
          void appendChangeLog(sessionId, ev); // Punkt 3: persistenter, nachlesbarer Feed
          if (ev.type === 'semantic_conflict') notifyConflictThrottled(sessionId, ev.payload.victim?.userId); // A2
        }
      } catch (err) {
        logger.error({ err, sessionId }, '[Awareness] text-observe Fehler (ignoriert)');
      }
    });
    const awareness = (ydoc as unknown as { awareness?: { on?: (e: string, cb: () => void) => void; getStates?: () => Map<number, unknown> } }).awareness;
    if (awareness?.on && awareness.getStates) {
      awareness.on('update', () => {
        try {
          const states = awareness.getStates!();
          void recordParticipants(sessionId, states); // Punkt 2: ClientID→Nutzer dauerhaft festhalten
          for (const ev of onAwareness(sessionId, states)) {
            broadcastToSession(sessionId, ev);
            void appendChangeLog(sessionId, ev); // Punkt 3
          }
        } catch { /* defensiv */ }
      });
    }

    ydoc.on('update', () => {
      const existing = saveTimers.get(sessionId);
      if (existing) clearTimeout(existing);

      const timer = setTimeout(async () => {
        try {
          const snapshot = Buffer.from(Y.encodeStateAsUpdate(ydoc));
          await Promise.all([
            redis.set(`session:${sessionId}:snapshot`, snapshot, 'EX', REDIS_SNAPSHOT_TTL),
            db.query(
              // UPSERT statt reinem UPDATE: wenn noch kein documents-Eintrag existiert
              // (erste Nutzung einer Session), würde ein reines UPDATE 0 Zeilen treffen
              // und den Snapshot still verlieren. INSERT ON CONFLICT erstellt den Eintrag.
              `INSERT INTO documents (session_id, content_snapshot, version, updated_at)
               VALUES ($2, $1, 1, NOW())
               ON CONFLICT (session_id) DO UPDATE
                 SET content_snapshot = EXCLUDED.content_snapshot,
                     updated_at       = NOW()`,
              [snapshot, sessionId]
            ),
          ]);
          logger.info({ sessionId }, '[M6] Debounce-Snapshot gespeichert');
        } catch (err) {
          logger.error({ err, sessionId }, '[M6] Debounce-Snapshot Fehler');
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
           VALUES ($1, $2, 1, NOW())
           ON CONFLICT (session_id) DO UPDATE
             SET content_snapshot = $2,
                 version          = documents.version + 1,
                 updated_at       = NOW()`,
          [sessionId, snapshot]
        ),
      ]);
      logger.info({ sessionId }, '[M6] Finaler Snapshot gespeichert');
    } catch (err) {
      logger.error({ err, sessionId }, '[M6] Speichern Fehler');
    }

    // M7: Automatische Versionierung beim Disconnect des letzten Nutzers.
    // 'system' als Autor, weil writeState server-seitig ausgelöst wird.
    try {
      const textContent = ydoc.getText('content').toString();
      await createVersion(sessionId, textContent, 'system');
      await pruneAutoVersions(sessionId);
      logger.info({ sessionId }, '[M7] Historien-Eintrag erstellt + bereinigt');
    } catch (err) {
      logger.error({ err, sessionId }, '[M7] Historien-Eintrag Fehler');
    }
  },
});

export function setupWebSocketServer(server: Server): void {
  const localWss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD });
  wss = localWss;

  // ── M5 Fix — Validierung im upgrade Event ────────────
  server.on('upgrade', async (request, socket, head) => {
    if (!request.url?.startsWith('/sync/')) {
      socket.destroy();
      return;
    }

    const sessionId = request.url.replace(/\/sync\/([^?]*).*/, '$1');

    if (!UUID_REGEX.test(sessionId)) {
      logger.warn({ sessionId }, '[WS] Ungültige Session-ID — abgelehnt');
      socket.destroy();
      return;
    }

    try {
      const result = await db.query(
        'SELECT id FROM sessions WHERE id = $1',
        [sessionId]
      );
      if (result.rows.length === 0) {
        logger.warn({ sessionId }, '[WS] Session nicht gefunden — abgelehnt');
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

      // N1: Mitgliedschaftsprüfung — nur Mitglieder dürfen die Session per WS öffnen.
      // Zusätzlich die Rolle ermitteln (für das Schreib-Gating im connection-Handler).
      try {
        if (!await checkSessionMembership(user.id, sessionId)) {
          logger.warn({ sessionId, userId: user.id }, '[WS] N1: Kein Mitglied — abgelehnt');
          socket.destroy();
          return;
        }
        (request as typeof request & { sessionRole?: SessionRole }).sessionRole =
          (await getSessionRole(user.id, sessionId)) ?? undefined;
      } catch {
        socket.destroy();
        return;
      }
    }

    // Session-ID einmal extrahiert — für den connection-Handler weitergeben
    (request as typeof request & { sessionId?: string }).sessionId = sessionId;

    localWss.handleUpgrade(request, socket, head, (ws) => {
      localWss.emit('connection', ws, request);
    });
  });

  localWss.on('connection', (ws, request) => {
    const augmented = request as typeof request & { authUserId?: string; sessionId?: string };
    const sessionId = augmented.sessionId ?? 'unknown';
    const authRequest = request as typeof request & { authUserId?: string };
    const userId = authRequest.authUserId ?? 'dev-user';

    // N3: Verbindungslimit pro Nutzer (Abuse-/DoS-Schutz). Bei Überschreitung wird die Verbindung geschlossen.
    const openForUser = userConnections.get(userId) ?? 0;
    if (openForUser >= WS_MAX_CONN_PER_USER) {
      logger.warn({ sessionId, userId, open: openForUser }, '[WS] Verbindungslimit erreicht — abgelehnt');
      ws.close(1008, 'connection limit reached');
      return;
    }
    userConnections.set(userId, openForUser + 1);
    connUsers.set(ws, userId); // für Schicht 2: Auslöser einer Änderung (tr.origin) auflösen

    const connId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const presenceKey = `presence:${sessionId}:${userId}:${connId}`;

    logger.info({ sessionId, userId, connId }, '[WS] connect');

    const isFirstLocalConnection = !sessionConnections.has(sessionId);
    if (isFirstLocalConnection) {
      sessionConnections.set(sessionId, new Set());
      // Erste lokale Verbindung für diese Session: Pub/Sub-Kanal abonnieren
      subscriber.subscribe(`session:${sessionId}:events`)
        .catch((err) => logger.error({ err, sessionId }, '[Pub/Sub] Subscribe Fehler'));
    }
    sessionConnections.get(sessionId)?.add(ws);

    redis.set(presenceKey, '1', 'EX', PRESENCE_TTL)
      .then(() => logger.info({ sessionId, userId, connId }, '[Presence] Key gesetzt'))
      .catch((err) => logger.error({ err, sessionId }, '[Presence] Key Fehler'));

    const heartbeat = setInterval(() => {
      redis.set(presenceKey, '1', 'EX', PRESENCE_TTL)
        .catch((err) => logger.error({ err, sessionId }, '[Presence] Heartbeat Fehler'));
    }, HEARTBEAT_INTERVAL);

    // N1 (Rollen): Editierrecht bestimmen und dem Client mitteilen (FE schaltet Editor read-only).
    // Dev-Modus (kein AUTH_SERVICE_URL): immer volle Rechte.
    const role = (request as typeof request & { sessionRole?: SessionRole }).sessionRole;
    const canEdit = !process.env.AUTH_SERVICE_URL || role === 'owner' || role === 'member';
    ws.send(JSON.stringify({ type: 'session.role', payload: { role: role ?? 'owner', can_edit: canEdit } }));

    if (canEdit) {
      setupWSConnection(ws, request, { docName: sessionId, gc: true });
    } else {
      // viewer/reviewer: lesen + Awareness ja, aber eingehende Yjs-Schreib-Updates werden verworfen.
      setupReadonlyConnection(ws, request, sessionId);
    }

    ws.on('close', () => {
      // N3: Nutzer-Verbindungszähler dekrementieren
      const left = (userConnections.get(userId) ?? 1) - 1;
      if (left <= 0) userConnections.delete(userId);
      else userConnections.set(userId, left);

      clearInterval(heartbeat);
      connUsers.delete(ws);
      redis.del(presenceKey)
        .then(() => logger.info({ sessionId, userId, connId }, '[Presence] Key gelöscht'))
        .catch((err) => logger.error({ err, sessionId }, '[Presence] Key löschen Fehler'));

      sessionConnections.get(sessionId)?.delete(ws);
      if (sessionConnections.get(sessionId)?.size === 0) {
        // Letzte lokale Verbindung weg: Debounce-Timer canceln (writeState übernimmt den finalen Save).
        const pendingTimer = saveTimers.get(sessionId);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          saveTimers.delete(sessionId);
        }
        sessionConnections.delete(sessionId);
        resetSession(sessionId); // Schicht-2-Zustand der Session aufräumen
        // Pub/Sub-Kanal abbestellen
        subscriber.unsubscribe(`session:${sessionId}:events`)
          .catch((err) => logger.error({ err, sessionId }, '[Pub/Sub] Unsubscribe Fehler'));
      }
      logger.info({ sessionId, userId }, '[WS] disconnect');
    });
  });
}

export function broadcastToSession(sessionId: string, data: unknown): void {
  redis.publish(`session:${sessionId}:events`, JSON.stringify(data))
    .catch((err) => logger.error({ err, sessionId }, '[Pub/Sub] Publish Fehler'));
}

// Schließt alle offenen WebSocket-Verbindungen und den WebSocket-Server.
// Muss vor httpServer.close() aufgerufen werden — sonst wartet httpServer.close()
// ewig auf das Ende der lang-lebigen WS-Verbindungen und der Callback feuert nie.
export async function closeWebSocketServer(): Promise<void> {
  if (!wss) return;

  // Laufende Debounce-Timer abbrechen — der finale Snapshot wird unten explizit geschrieben,
  // damit kein Inhalt verloren geht (Timer würden sonst einfach gecancelt ohne Save).
  saveTimers.forEach((timer) => clearTimeout(timer));
  saveTimers.clear();

  // Alle aktiven Sessions persistieren BEVOR die Verbindungen getrennt werden.
  const flushPromises: Promise<void>[] = [];
  for (const [sessionId] of sessionConnections) {
    const ydoc = yjsDocs.get(sessionId);
    if (!ydoc) continue;

    flushPromises.push(
      (async () => {
        try {
          const snapshot = Buffer.from(Y.encodeStateAsUpdate(ydoc));
          await Promise.all([
            redis.set(`session:${sessionId}:snapshot`, snapshot, 'EX', REDIS_SNAPSHOT_TTL),
            db.query(
              `INSERT INTO documents (session_id, content_snapshot, version, updated_at)
               VALUES ($2, $1, 1, NOW())
               ON CONFLICT (session_id) DO UPDATE
                 SET content_snapshot = EXCLUDED.content_snapshot,
                     updated_at       = NOW()`,
              [snapshot, sessionId]
            ),
          ]);
          logger.info({ sessionId }, '[Shutdown] Snapshot gespeichert');
        } catch (err) {
          logger.error({ err, sessionId }, '[Shutdown] Snapshot-Fehler');
        }
      })()
    );
  }

  if (flushPromises.length > 0) {
    await Promise.allSettled(flushPromises);
    logger.info(`[Shutdown] ${flushPromises.length} Session(s) gespeichert`);
  }

  // Jetzt alle Verbindungen trennen
  sessionConnections.forEach((clients) => {
    clients.forEach((ws) => ws.terminate());
  });
  sessionConnections.clear();

  return new Promise((resolve) => {
    wss!.close(() => {
      logger.info('[Shutdown] WebSocket-Server geschlossen');
      resolve();
    });
  });
}

export function getActiveSessionCount(): number {
  return sessionConnections.size;
}

export function getActiveWsConnectionCount(): number {
  let count = 0;
  sessionConnections.forEach((clients) => { count += clients.size; });
  return count;
}