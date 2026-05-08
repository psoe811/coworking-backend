// M5 — WebSocket Server Tests
// Prüft Verbindungsaufbau, URL-Routing und Redis-Tracking (SADD/SREM).
// Startet einen echten HTTP-Server auf einem zufälligen Port — kein Docker nötig, da Redis gemockt ist.
import { createServer, Server } from 'http';
import WebSocket from 'ws';
import { app } from '../app';
import { setupWebSocketServer } from '../services/websocket/controller';
import { redis } from '../config/redis';

// Redis-Methoden werden ersetzt — wir wollen nur prüfen ob sie korrekt aufgerufen werden.
jest.mock('../config/redis', () => ({
  redis: {
    sadd: jest.fn().mockResolvedValue(1),
    srem: jest.fn().mockResolvedValue(1),
    smembers: jest.fn().mockResolvedValue([]),
  },
  connectRedis: jest.fn().mockResolvedValue(undefined),
  subscriber: {
    subscribe: jest.fn().mockResolvedValue(undefined),
    on: jest.fn(),
    unsubscribe: jest.fn(),
  },
  CHANNEL: {
    sessionUpdates: jest.fn(),
    activeUsers: jest.fn(),
  },
}));

// y-websocket Protokoll-Logik ausblenden — wir testen nur Routing und Redis, nicht das Yjs-Protokoll.
jest.mock('y-websocket/bin/utils', () => ({
  setupWSConnection: jest.fn(),
}));

describe('M5 — WebSocket Server', () => {
  let server: Server;
  let port: number;

  // Vor allen Tests: echten HTTP-Server starten. Port 0 → Betriebssystem wählt freien Port automatisch.
  beforeAll((done) => {
    server = createServer(app);
    setupWebSocketServer(server);
    server.listen(0, () => {
      port = (server.address() as { port: number }).port;
      done();
    });
  });

  // Nach allen Tests: Server sauber schließen, damit kein Port blockiert bleibt.
  afterAll((done) => {
    server.close(done);
  });

  // Mock-Implementierungen vor jedem Test zurücksetzen, damit sich Tests nicht gegenseitig beeinflussen.
  beforeEach(() => {
    (redis.sadd as jest.Mock).mockResolvedValue(1);
    (redis.srem as jest.Mock).mockResolvedValue(1);
  });

  // Basistest: Der Server muss WebSocket-Verbindungen auf /sync/:sessionId annehmen.
  it('nimmt WebSocket-Verbindung auf /sync/:sessionId an', (done) => {
    const ws = new WebSocket(`ws://localhost:${port}/sync/test-session-1`);
    ws.on('open', () => {
      // readyState === 1 (OPEN) bedeutet: Verbindung steht und ist bereit für Nachrichten.
      expect(ws.readyState).toBe(WebSocket.OPEN);
      ws.close();
      done();
    });
    ws.on('error', done);
  });

  // Sicherheitstest: Verbindungen auf anderen Pfaden müssen sofort abgewiesen werden.
  // Verhindert, dass beliebige WebSocket-Clients sich an den Server hängen.
  it('lehnt Verbindungen auf ungültigem Pfad ab', (done) => {
    const ws = new WebSocket(`ws://localhost:${port}/ungueltig`);
    // Bei abgewiesener Verbindung feuern 'error' und 'close' beide — finish verhindert done() zweimal.
    let finished = false;
    const finish = () => { if (!finished) { finished = true; done(); } };
    ws.on('close', finish);
    ws.on('error', finish);
  });

  // M5 Teil B: Beim Verbindungsaufbau muss der Nutzer in Redis eingetragen werden (SADD).
  // Damit ist er in der aktiven Nutzerliste sichtbar (GET /api/sessions/:id → active_users).
  it('schreibt Nutzer bei Connect in Redis (SADD)', (done) => {
    const ws = new WebSocket(`ws://localhost:${port}/sync/test-session-2`);
    ws.on('open', () => {
      // Kurze Verzögerung: SADD ist async, wir warten bis der Aufruf abgeschlossen ist.
      setTimeout(() => {
        expect(redis.sadd as jest.Mock).toHaveBeenCalledWith(
          'session:test-session-2:users',
          'dev-user'
        );
        ws.close();
        done();
      }, 50);
    });
    ws.on('error', done);
  });

  // M5 Teil B: Zwei Clients derselben Session → beide müssen separat in Redis eingetragen werden.
  // Sichert ab, dass die Nutzerliste bei mehreren gleichzeitigen Teilnehmern korrekt befüllt wird.
  it('trägt zwei Clients derselben Session separat in Redis ein', (done: jest.DoneCallback) => {
    const ws1 = new WebSocket(`ws://localhost:${port}/sync/shared-session`);
    ws1.on('open', () => {
      const ws2 = new WebSocket(`ws://localhost:${port}/sync/shared-session`);
      ws2.on('open', () => {
        setTimeout(() => {
          // mock.calls enthält alle bisherigen Aufrufe — beide Connects müssen darin stehen.
          expect((redis.sadd as jest.Mock).mock.calls).toEqual([
            ['session:shared-session:users', 'dev-user'],
            ['session:shared-session:users', 'dev-user'],
          ]);
          ws1.close();
          ws2.close();
          done();
        }, 50);
      });
      ws2.on('error', done);
    });
    ws1.on('error', done);
  });

  // M5 Teil B: Beim Trennen muss der Nutzer aus Redis entfernt werden (SREM).
  // Verhindert "Geister-Nutzer" in der Nutzerliste nach dem Disconnect.
  it('entfernt Nutzer bei Disconnect aus Redis (SREM)', (done) => {
    const ws = new WebSocket(`ws://localhost:${port}/sync/test-session-3`);
    ws.on('open', () => ws.close());
    ws.on('close', () => {
      setTimeout(() => {
        expect(redis.srem as jest.Mock).toHaveBeenCalledWith(
          'session:test-session-3:users',
          'dev-user'
        );
        done();
      }, 50);
    });
    ws.on('error', done);
  });

});
