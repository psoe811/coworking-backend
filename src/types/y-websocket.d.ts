// Manuelle Typdefinition für y-websocket/bin/utils.
// Das Paket liefert keine eigenen TypeScript-Typen — ohne diese Datei
// würde TypeScript den Import in controller.ts ablehnen.
declare module 'y-websocket/bin/utils' {
  import { WebSocket } from 'ws';
  import { IncomingMessage } from 'http';

  // Bindet eine WebSocket-Verbindung an ein Yjs-Dokument.
  // Erstellt ein neues Dokument wenn docName noch unbekannt, sonst gibt es das vorhandene zurück.
  // gc: Garbage Collection für veraltete CRDT-Updates aktivieren.
  export function setupWSConnection(
    conn: WebSocket,
    req: IncomingMessage,
    opts?: { docName?: string; gc?: boolean }
  ): void;
}