import { Server } from 'http';
import { WebSocketServer } from 'ws';
import { setupWSConnection, setPersistence } from 'y-websocket/bin/utils';
import { redis } from '../../config/redis';
import { db } from '../../config/db';
import { validateToken } from '../../middleware/auth';
import * as Y from 'yjs';

const sessionConnections = new Map<string, Set<any>>();

// ── M6 — Persistenz einrichten ──────────────────────────
setPersistence({
  provider: null,

  // Dokument laden + sofort bei Änderung speichern:
  bindState: async (sessionId: string, ydoc: Y.Doc) => {
    try {
      // Snapshot laden:
      const result = await db.query(
        `SELECT content_snapshot FROM documents WHERE session_id = $1`,
        [sessionId]
      )
      if (result.rows[0]?.content_snapshot) {
        Y.applyUpdate(ydoc, result.rows[0].content_snapshot)
        console.log(`[M6] Snapshot geladen: ${sessionId} ✅`)
      } else {
        console.log(`[M6] Kein Snapshot: ${sessionId} → neues Dokument`)
      }
    } catch (err) {
      console.error(`[M6] Laden Fehler:`, err)
    }

    // Sofort bei jeder Änderung speichern:
    ydoc.on('update', async () => {
      try {
        const snapshot = Buffer.from(Y.encodeStateAsUpdate(ydoc))
        await db.query(
          `UPDATE documents
           SET content_snapshot = $1,
               updated_at = NOW()
           WHERE session_id = $2`,
          [snapshot, sessionId]
        )
        console.log(`[M6] Live-Snapshot: ${sessionId} ✅`)
      } catch (err) {
        console.error(`[M6] Live-Snapshot Fehler:`, err)
      }
    })
  },

  // Letzter Snapshot beim Session-Ende:
  writeState: async (sessionId: string, ydoc: Y.Doc) => {
    try {
      const snapshot = Buffer.from(Y.encodeStateAsUpdate(ydoc))
      await db.query(
        `UPDATE documents
         SET content_snapshot = $1,
             version = version + 1,
             updated_at = NOW()
         WHERE session_id = $2`,
        [snapshot, sessionId]
      )
      console.log(`[M6] Snapshot gespeichert: ${sessionId} ✅`)
    } catch (err) {
      console.error(`[M6] Speichern Fehler:`, err)
    }
  }
})

export function setupWebSocketServer(server: Server): void {
  const wss = new WebSocketServer({ noServer: true });

  // ── M5 Fix — Validierung im upgrade Event ────────────
  server.on('upgrade', async (request, socket, head) => {
    if (!request.url?.startsWith('/sync/')) {
      socket.destroy();
      return;
    }

    const sessionId = request.url?.replace(/\/sync\/([^?]*).*/, '$1') ?? ''
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

    if (!uuidRegex.test(sessionId)) {
      console.log(`[WS] Ungültige Session-ID: ${sessionId} → abgelehnt!`)
      socket.destroy()
      return
    }

    try {
      const result = await db.query(
        'SELECT id FROM sessions WHERE id = $1',
        [sessionId]
      )
      if (result.rows.length === 0) {
        console.log(`[WS] Session nicht gefunden: ${sessionId} → abgelehnt!`)
        socket.destroy()
        return
      }
    } catch {
      socket.destroy()
      return
    }

    // ── M12 — Token-Validierung (aktiviert wenn AUTH_SERVICE_URL gesetzt) ──────
    const serviceUrl = process.env.AUTH_SERVICE_URL;
    if (serviceUrl) {
      const urlParams = new URL(request.url ?? '/', 'http://localhost');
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
      // userId und userName für die Verbindung im Upgrade-Request speichern
      (request as typeof request & { authUserId?: string; authUserName?: string }).authUserId = user.id;
      (request as typeof request & { authUserName?: string }).authUserName = user.name;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws, request) => {
    const sessionId = request.url?.replace(/\/sync\/([^?]*).*/, '$1') ?? 'unknown';
    const authRequest = request as typeof request & { authUserId?: string };
   // NEU:
const urlParams = new URLSearchParams(request.url?.split('?')[1] ?? '');
const userId = authRequest.authUserId ?? urlParams.get('userId') ?? `user-${Math.random().toString(36).substr(2, 9)}`;

    console.log(`[WS] connect | session: ${sessionId} | user: ${userId}`);

    if (!sessionConnections.has(sessionId)) {
      sessionConnections.set(sessionId, new Set());
    }
    sessionConnections.get(sessionId)?.add(ws);

    redis.sadd(`session:${sessionId}:users`, userId)
      .then(() => console.log(`[Redis] SADD session:${sessionId}:users ${userId} ✅`))
      .catch((err) => console.error(`[Redis] SADD Fehler:`, err));

    setupWSConnection(ws, request, { docName: sessionId, gc: true });

    ws.on('close', () => {
      sessionConnections.get(sessionId)?.delete(ws);
      if (sessionConnections.get(sessionId)?.size === 0) {
        sessionConnections.delete(sessionId);
      }
      console.log(`[WS] disconnect | session: ${sessionId} | user: ${userId}`);
      redis.srem(`session:${sessionId}:users`, userId)
        .then(() => console.log(`[Redis] SREM session:${sessionId}:users ${userId} ✅`))
        .catch((err) => console.error(`[Redis] SREM Fehler:`, err));
    });
  });
}

export function broadcastToSession(sessionId: string, data: unknown): void {
  const connections = sessionConnections.get(sessionId);
  if (!connections) return;
  const message = JSON.stringify(data);
  connections.forEach((ws) => ws.send(message));
}
