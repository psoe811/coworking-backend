// WebSocket-Controller: richtet den Echtzeit-Kanal für Kollaboration ein.
// Wird in index.ts aufgerufen bevor der Server startet.
// WebSocket ermöglicht eine dauerhafte Verbindung — der Server kann jederzeit Nachrichten
// an den Browser schicken ohne dass dieser erst fragen muss (anders als bei HTTP).
import { Server } from 'http';
import { WebSocketServer } from 'ws';
import { setupWSConnection } from 'y-websocket/bin/utils';

// Nimmt den HTTP-Server entgegen und hängt den WebSocket-Server daran.
// Beide teilen sich so denselben Port (3000) — kein zweiter Port nötig.
export function setupWebSocketServer(server: Server): void {
  // TODO M4: Yjs y-websocket Server einbinden
  // - y-websocket Provider initialisieren (verwaltet Yjs-Dokumente serverseitig)
  // - Pro Session-ID ein eigenes Yjs-Dokument verwalten (Isolation zwischen Sessions)
  // - WebSocket-Verbindungen auf den Pfad /sync routen
  
  // WebSocket anlegen
  const wss = new WebSocketServer({ noServer: true });

  // Event-Listener auf server
  server.on('upgrade', (request, socket, head) => {
    if (!request.url?.startsWith('/sync/')){
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws, request) => {
    const sessionId = request.url?.replace('/sync/', '') ?? 'unknown';

    console.log(`[WS] connect | session: ${sessionId}`);

    setupWSConnection(ws, request, { docName: sessionId, gc: true});

    ws.on('close', () => {
      console.log(`[WS] disconnect | session: ${sessionId}`);
    });
  });


}
