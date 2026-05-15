import { Server } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { setupWSConnection } from 'y-websocket/bin/utils';
import { redis, subscriber } from '../../config/redis';

const sessionClients = new Map<string, Set<WebSocket>>();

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

    if (!sessionClients.has(sessionId)) {
      sessionClients.set(sessionId, new Set());
    }
    sessionClients.get(sessionId)!.add(ws);


    // Teil B — Nutzer zu Redis hinzufügen:
    redis.sadd(`session:${sessionId}:users`, userId)
      .then(() => console.log(`[Redis] SADD session:${sessionId}:users ${userId} ✅`))
      .catch((err) => console.error(`[Redis] SADD Fehler:`, err));

    setupWSConnection(ws, request, { docName: sessionId, gc: true });

    ws.on('close', () => {
      console.log(`[WS] disconnect | session: ${sessionId} | user: ${userId}`);

      sessionClients.get(sessionId)?.delete(ws);

      redis.srem(`session:${sessionId}:users`, userId)
        .then(() => console.log(`[Redis] SREM session:${sessionId}:users ${userId} ✅`))
        .catch((err) => console.error(`[Redis] SREM Fehler:`, err));
    });
  });

  subscriber.on('ready', () => {
    subscriber.psubscribe('session:*:updates');
  });
  subscriber.on('pmessage', (_pattern, channel, message) => {
    const sessionId = channel.split(':')[1];

    const clients = sessionClients.get(sessionId);
    if (!clients) return;

    clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    });
  });
}