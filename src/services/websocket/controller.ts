import { Server } from 'http';
import { WebSocketServer } from 'ws';
import { setupWSConnection, setPersistence } from 'y-websocket/bin/utils';
import { redis } from '../../config/redis';
import { db } from '../../config/db';
import * as Y from 'yjs';

const sessionConnections = new Map<string, Set<any>>();

// ── M6 — Persistenz einrichten ──────────────────────────
 setPersistence({
  provider: null,
  
  // Dokument laden wenn Session startet:
  bindState: async (sessionId: string, ydoc: Y.Doc) => {
    try {
      const result = await db.query(
        `SELECT content_snapshot 
         FROM documents 
         WHERE session_id = $1`,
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
  },

  // Dokument speichern wenn Session endet:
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

  server.on('upgrade', (request, socket, head) => {
    if (!request.url?.startsWith('/sync/')) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', async (ws, request) => {
    const sessionId = request.url?.replace('/sync/', '') ?? 'unknown';
    const userId = 'dev-user';

    console.log(`[WS] connect | session: ${sessionId} | user: ${userId}`);

    if (!sessionConnections.has(sessionId)) {
      sessionConnections.set(sessionId, new Set());
    }
    sessionConnections.get(sessionId)?.add(ws);

    // Redis — Nutzer hinzufügen:
    redis.sadd(`session:${sessionId}:users`, userId)
      .then(() => console.log(`[Redis] SADD session:${sessionId}:users ${userId} ✅`))
      .catch((err) => console.error(`[Redis] SADD Fehler:`, err));

    // y-websocket übernimmt Sync + Persistenz via setPersistence:
    setupWSConnection(ws, request, { docName: sessionId, gc: true });

    ws.on('close', async () => {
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
  connections.forEach((ws) => {
    ws.send(message);
  });
}