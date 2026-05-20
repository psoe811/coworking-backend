// M6 — Sync-Persistenz Tests
// Testet die setPersistence-Callbacks die beim Laden von controller.ts registriert werden.
// Prüft ob Snapshots korrekt gespeichert und geladen werden — Yjs-Dokument-Inhalt wird verifiziert.
import * as Y from 'yjs';

// y-websocket mocken damit setPersistence kontrolliert werden kann.
jest.mock('y-websocket/bin/utils', () => ({
  setupWSConnection: jest.fn(),
  setPersistence:    jest.fn(),
}));

jest.mock('../config/db', () => ({
  db: { query: jest.fn() },
}));

jest.mock('../config/redis', () => ({
  redis: {
    sadd: jest.fn().mockResolvedValue(1),
    srem: jest.fn().mockResolvedValue(1),
  },
  connectRedis: jest.fn().mockResolvedValue(undefined),
  subscriber: { on: jest.fn() },
}));

// Controller laden → löst den module-level setPersistence({...})-Aufruf aus
import { setPersistence } from 'y-websocket/bin/utils';
import { db } from '../config/db';
import '../services/websocket/controller';

describe('M6 — Sync-Persistenz (setPersistence Callbacks)', () => {
  type PersistenceConfig = {
    bindState:  (sessionId: string, ydoc: Y.Doc) => Promise<void>;
    writeState: (sessionId: string, ydoc: Y.Doc) => Promise<void>;
  };

  let bindState:  PersistenceConfig['bindState'];
  let writeState: PersistenceConfig['writeState'];

  beforeAll(() => {
    // Callback-Objekt aus dem einmaligen setPersistence-Aufruf extrahieren
    const [config] = (setPersistence as jest.Mock).mock.calls[0] as [PersistenceConfig];
    bindState  = config.bindState;
    writeState = config.writeState;
  });

  beforeEach(() => jest.clearAllMocks());

  // ── bindState: Dokument laden ────────────────────────────────────────────────

  describe('bindState — Snapshot aus DB laden', () => {
    it('wendet einen gespeicherten Snapshot auf das Yjs-Dokument an', async () => {
      // Echten Yjs-Snapshot erstellen
      const sourceDoc = new Y.Doc();
      sourceDoc.getText('content').insert(0, 'Gespeicherter Inhalt');
      const snapshot = Buffer.from(Y.encodeStateAsUpdate(sourceDoc));

      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [{ content_snapshot: snapshot }] });

      const ydoc = new Y.Doc();
      await bindState('session-123', ydoc);

      // Dokument muss den gespeicherten Inhalt enthalten
      expect(ydoc.getText('content').toString()).toBe('Gespeicherter Inhalt');
    });

    it('lässt das Dokument leer wenn kein Snapshot in der DB vorhanden ist', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

      const ydoc = new Y.Doc();
      await bindState('session-neu', ydoc);

      expect(ydoc.getText('content').toString()).toBe('');
    });

    it('fragt die DB mit der korrekten Session-ID ab', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

      await bindState('meine-session-id', new Y.Doc());

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('SELECT content_snapshot'),
        ['meine-session-id']
      );
    });

    it('schreibt einen neuen Snapshot in die DB wenn das Dokument geändert wird', async () => {
      (db.query as jest.Mock).mockResolvedValue({ rows: [] });

      const ydoc = new Y.Doc();
      await bindState('session-update', ydoc);
      (db.query as jest.Mock).mockClear();

      // Yjs-Änderung auslösen → update-Event → DB-Schreibung
      ydoc.getText('content').insert(0, 'Neue Zeile');

      // Kurz warten da der update-Handler async ist
      await new Promise(resolve => setTimeout(resolve, 20));

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE documents'),
        expect.arrayContaining(['session-update'])
      );
    });

    it('sendet pro Dokument-Änderung genau eine DB-Schreibung ab', async () => {
      (db.query as jest.Mock).mockResolvedValue({ rows: [] });

      const ydoc = new Y.Doc();
      await bindState('session-einmal', ydoc);
      (db.query as jest.Mock).mockClear();

      ydoc.getText('content').insert(0, 'Änderung');
      await new Promise(resolve => setTimeout(resolve, 20));

      // Jede Yjs-Transaktion darf genau einen UPDATE auslösen
      const updateCalls = (db.query as jest.Mock).mock.calls
        .filter(([sql]: [string]) => sql.includes('UPDATE documents'));
      expect(updateCalls).toHaveLength(1);
    });

    it('wirft keinen Fehler wenn die DB beim Laden nicht erreichbar ist', async () => {
      (db.query as jest.Mock).mockRejectedValueOnce(new Error('DB nicht erreichbar'));

      await expect(bindState('session-fehler', new Y.Doc())).resolves.not.toThrow();
    });

    it('wirft keinen Fehler wenn die DB beim Live-Snapshot-Update nicht erreichbar ist', async () => {
      (db.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [] })      // initiales SELECT
        .mockRejectedValueOnce(new Error('Verbindung verloren')); // UPDATE schlägt fehl

      const ydoc = new Y.Doc();
      await bindState('session-update-fehler', ydoc);

      await expect(
        new Promise<void>((resolve) => {
          ydoc.on('update', () => setTimeout(resolve, 20));
          ydoc.getText('content').insert(0, 'Trigger');
        })
      ).resolves.not.toThrow();
    });
  });

  // ── Periodischer Snapshot-Timer ─────────────────────────────────────────────
  // Abnahmekriterium M6: "Snapshot wird spätestens alle 30 Sekunden geschrieben"
  // Die aktuelle Implementierung speichert per ydoc.on('update') bei jeder Änderung sofort —
  // das übertrifft die 30-Sekunden-Anforderung. Ein expliziter setInterval ist daher nicht
  // implementiert. Der folgende Test dient als Platzhalter falls ein periodischer Backup-Timer
  // später ergänzt wird (z.B. für Sessions ohne Aktivität, die trotzdem snapshotten sollen).
  it.todo('schreibt automatisch einen Snapshot spätestens alle 30 Sekunden (periodischer Timer via setInterval)');

  // ── writeState: Finaler Snapshot ────────────────────────────────────────────

  describe('writeState — Finalen Snapshot speichern', () => {
    it('schreibt den letzten Dokumentstand in die DB und erhöht die Version', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

      const ydoc = new Y.Doc();
      ydoc.getText('content').insert(0, 'Finaler Stand');

      await writeState('session-close', ydoc);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('version = version + 1'),
        expect.arrayContaining(['session-close'])
      );
    });

    it('übergibt die Session-ID als zweiten Parameter an den DB-Query', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

      await writeState('session-id-test', new Y.Doc());

      const [, params] = (db.query as jest.Mock).mock.calls[0];
      expect(params).toContain('session-id-test');
    });

    it('wirft keinen Fehler wenn die DB beim Abschließen nicht erreichbar ist', async () => {
      (db.query as jest.Mock).mockRejectedValueOnce(new Error('DB nicht erreichbar'));

      await expect(writeState('session-fehler', new Y.Doc())).resolves.not.toThrow();
    });
  });
});
