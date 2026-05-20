declare module 'y-websocket/bin/utils' {
  import { WebSocket } from 'ws';
  import { IncomingMessage } from 'http';

  export function setupWSConnection(
    conn: WebSocket,
    req: IncomingMessage,
    opts?: { docName?: string; gc?: boolean }
  ): void;

  export function setPersistence(persistence: {
    bindState: (docName: string, ydoc: any) => Promise<void>;
    writeState: (docName: string, ydoc: any) => Promise<void>;
    provider: any;
  } | null): void;

  export function getPersistence(): any;
}