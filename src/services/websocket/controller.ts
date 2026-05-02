// WebSocket-Controller: richtet den Echtzeit-Kanal für Kollaboration ein.
// Wird in index.ts aufgerufen bevor der Server startet.
// WebSocket ermöglicht eine dauerhafte Verbindung — der Server kann jederzeit Nachrichten
// an den Browser schicken ohne dass dieser erst fragen muss (anders als bei HTTP).
import { Server } from 'http';

// Nimmt den HTTP-Server entgegen und hängt den WebSocket-Server daran.
// Beide teilen sich so denselben Port (3000) — kein zweiter Port nötig.
export function setupWebSocketServer(_server: Server): void {
  // TODO M4: Yjs y-websocket Server einbinden
  // - y-websocket Provider initialisieren (verwaltet Yjs-Dokumente serverseitig)
  // - Pro Session-ID ein eigenes Yjs-Dokument verwalten (Isolation zwischen Sessions)
  // - WebSocket-Verbindungen auf den Pfad /sync routen
}
