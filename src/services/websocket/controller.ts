  import { Server } from 'http';
  import { WebSocketServer } from 'ws';
  import { setupWSConnection } from 'y-websocket/bin/utils';
  import { redis } from '../../config/redis';

  const sessionConnections = new Map <string, Set<any>>();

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

    wss.on('connection', (ws, request) => {
      const sessionId = request.url?.replace('/sync/', '') ?? 'unknown';
      const userId = 'dev-user';

      console.log(`[WS] connect | session: ${sessionId} | user: ${userId}`);

      if (!sessionConnections.has(sessionId)) {
        sessionConnections.set(sessionId, new Set());
      }

      sessionConnections.get(sessionId)?.add(ws);

      // Teil B ??? Nutzer zu Redis hinzuf??gen:
      redis.sadd(`session:${sessionId}:users`, userId)
          .then(() => console.log(`[Redis] SADD session:${sessionId}:users ${userId} ???`))
          .catch((err) => console.error(`[Redis] SADD Fehler:`, err));

      setupWSConnection(ws, request, { docName: sessionId, gc: true });

      ws.on('close', () => {

        sessionConnections.get(sessionId)?.delete(ws);

        if (sessionConnections.get(sessionId)?.size === 0) {
          sessionConnections.delete(sessionId);
        }
        console.log(`[WS] disconnect | session: ${sessionId} | user: ${userId}`);

        redis.srem(`session:${sessionId}:users`, userId)
            .then(() => console.log(`[Redis] SREM session:${sessionId}:users ${userId} ???`))
            .catch((err) => console.error(`[Redis] SREM Fehler:`, err));
      });
    });
  }

  export function broadcastToSession(sessionId: string, data: unknown): void {
    const connections = sessionConnections.get(sessionId);

    if (!connections) {
      return;
    }

    const message = JSON.stringify(data);

    connections.forEach((ws) => {
      ws.send(message);
    });
  }


