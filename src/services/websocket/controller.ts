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
  // WebSocket-Server: nimmt keine eigenen Verbindungen an, bekommt sie manuell übergeben
  const wss = new WebSocketServer({ noServer: true });

  // Nur Verbindungen auf /sync/:sessionId akzeptieren, alle anderen sofort schließen
  server.on('upgrade', (request, socket, head) => {
    if (!request.url?.startsWith('/sync/')){
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  // Pro Verbindung: Session-ID extrahieren, Yjs-Dokument zuweisen, Verbindung loggen
  wss.on('connection', (ws, request) => {
    const sessionId = request.url?.replace('/sync/', '') ?? 'unknown';

    console.log(`[WS] connect | session: ${sessionId}`);

    setupWSConnection(ws, request, { docName: sessionId, gc: true});

    ws.on('close', () => {
      console.log(`[WS] disconnect | session: ${sessionId}`);
    });
  });


}
