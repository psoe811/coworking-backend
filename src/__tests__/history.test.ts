// M7 — Versionsverlauf Tests
// Zwei Ebenen: (1) HTTP-Routen mit gemocktem Service, (2) Service-Logik direkt.
// Kein Docker nötig — History-Service arbeitet in-memory.
import request from 'supertest';
import { app } from '../app';

// History-Service mocken damit Route-Tests unabhängig von der Service-Implementierung sind.
jest.mock('../services/history/history.service', () => ({
  createVersion: jest.fn(),
  getHistory:    jest.fn(),
  getVersion:    jest.fn(),
  getDiff:       jest.fn(),
}));

jest.mock('../config/db', () => ({
  db: { query: jest.fn() },
}));

jest.mock('../config/redis', () => ({
  redis: { sadd: jest.fn().mockResolvedValue(1), srem: jest.fn().mockResolvedValue(1) },
  connectRedis: jest.fn().mockResolvedValue(undefined),
  subscriber: { on: jest.fn() },
}));

jest.mock('y-websocket/bin/utils', () => ({
  setupWSConnection: jest.fn(),
  setPersistence:    jest.fn(),
}));

import { createVersion, getHistory, getVersion, getDiff } from '../services/history/history.service';

const FAKE_VERSION = {
  id: 'version-uuid-1',
  sessionId: 'session-123',
  versionNumber: 1,
  content: 'SELECT * FROM users',
  authorId: 'user-abc',
  createdAt: new Date().toISOString(),
};

// ── Route-Tests ────────────────────────────────────────────────────────────────

describe('M7 — Versionsverlauf (Routen)', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('POST /api/sessions/:id/history', () => {
    it('speichert eine neue Version und gibt 201 mit Versions-Metadaten zurück', async () => {
      (createVersion as jest.Mock).mockReturnValueOnce(FAKE_VERSION);

      const res = await request(app)
        .post('/api/sessions/session-123/history')
        .send({ content: 'SELECT * FROM users', authorId: 'user-abc' });

      expect(res.status).toBe(201);
      expect(res.body.versionNumber).toBe(1);
      expect(res.body.authorId).toBe('user-abc');
      expect(res.body.content).toBe('SELECT * FROM users');
    });

    it('verwendet "mock-user" als Fallback wenn authorId nicht mitgeschickt wird', async () => {
      (createVersion as jest.Mock).mockReturnValueOnce({ ...FAKE_VERSION, authorId: 'mock-user' });

      await request(app)
        .post('/api/sessions/session-123/history')
        .send({ content: 'SELECT 1' });

      expect(createVersion).toHaveBeenCalledWith('session-123', 'SELECT 1', 'mock-user');
    });

    it('verwendet leeren String als Fallback wenn content fehlt', async () => {
      (createVersion as jest.Mock).mockReturnValueOnce({ ...FAKE_VERSION, content: '' });

      await request(app)
        .post('/api/sessions/session-123/history')
        .send({});

      expect(createVersion).toHaveBeenCalledWith('session-123', '', expect.any(String));
    });
  });

  describe('GET /api/sessions/:id/history', () => {
    it('gibt die vollständige Versionsliste mit Autor und Zeitstempel zurück', async () => {
      (getHistory as jest.Mock).mockReturnValueOnce([
        FAKE_VERSION,
        { ...FAKE_VERSION, versionNumber: 2, content: 'SELECT id FROM users' },
      ]);

      const res = await request(app).get('/api/sessions/session-123/history');

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0]).toHaveProperty('authorId');
      expect(res.body[0]).toHaveProperty('createdAt');
      expect(res.body[0]).toHaveProperty('versionNumber');
    });

    it('gibt leeres Array zurück wenn noch keine Versionen gespeichert wurden', async () => {
      (getHistory as jest.Mock).mockReturnValueOnce([]);

      const res = await request(app).get('/api/sessions/session-123/history');

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });
  });

  describe('GET /api/sessions/:id/history/:version', () => {
    it('gibt den exakten Inhalt der angeforderten Version zurück', async () => {
      (getVersion as jest.Mock).mockReturnValueOnce(FAKE_VERSION);

      const res = await request(app).get('/api/sessions/session-123/history/1');

      expect(res.status).toBe(200);
      expect(res.body.content).toBe('SELECT * FROM users');
      expect(res.body.versionNumber).toBe(1);
    });

    it('gibt 404 zurück wenn die Version nicht existiert', async () => {
      (getVersion as jest.Mock).mockReturnValueOnce(undefined);

      const res = await request(app).get('/api/sessions/session-123/history/99');

      expect(res.status).toBe(404);
    });

    it('gibt 400 zurück wenn die Versionsnummer keine Zahl ist', async () => {
      const res = await request(app).get('/api/sessions/session-123/history/abc');

      expect(res.status).toBe(400);
    });

    it('ruft den Service mit der korrekten Session-ID und Versionsnummer auf', async () => {
      (getVersion as jest.Mock).mockReturnValueOnce(FAKE_VERSION);

      await request(app).get('/api/sessions/session-123/history/1');

      expect(getVersion).toHaveBeenCalledWith('session-123', 1);
    });
  });

  describe('GET /api/sessions/:id/history/diff', () => {
    it('gibt einen Diff mit hinzugefügten (+) und entfernten (-) Zeilen zurück', async () => {
      (getDiff as jest.Mock).mockReturnValueOnce({
        from: 1, to: 2,
        diff: ['- SELECT * FROM users', '+ SELECT id FROM users'],
      });

      const res = await request(app).get('/api/sessions/session-123/history/diff?from=1&to=2');

      expect(res.status).toBe(200);
      expect(res.body.diff).toContain('- SELECT * FROM users');
      expect(res.body.diff).toContain('+ SELECT id FROM users');
    });

    it('gibt einen leeren Diff zurück wenn beide Versionen identisch sind', async () => {
      (getDiff as jest.Mock).mockReturnValueOnce({ from: 1, to: 2, diff: [] });

      const res = await request(app).get('/api/sessions/session-123/history/diff?from=1&to=2');

      expect(res.status).toBe(200);
      expect(res.body.diff).toEqual([]);
    });

    it('gibt 400 zurück wenn der from-Parameter fehlt', async () => {
      const res = await request(app).get('/api/sessions/session-123/history/diff?to=2');
      expect(res.status).toBe(400);
    });

    it('gibt 400 zurück wenn der to-Parameter fehlt', async () => {
      const res = await request(app).get('/api/sessions/session-123/history/diff?from=1');
      expect(res.status).toBe(400);
    });

    it('gibt 400 zurück wenn from kein gültiger Integer ist', async () => {
      const res = await request(app).get('/api/sessions/session-123/history/diff?from=abc&to=2');
      expect(res.status).toBe(400);
    });

    it('gibt 404 zurück wenn eine der angegebenen Versionen nicht existiert', async () => {
      (getDiff as jest.Mock).mockReturnValueOnce(undefined);

      const res = await request(app).get('/api/sessions/session-123/history/diff?from=1&to=99');

      expect(res.status).toBe(404);
    });

    it('ruft den Service mit Session-ID, from und to auf', async () => {
      (getDiff as jest.Mock).mockReturnValueOnce({ from: 2, to: 5, diff: [] });

      await request(app).get('/api/sessions/session-123/history/diff?from=2&to=5');

      expect(getDiff).toHaveBeenCalledWith('session-123', 2, 5);
    });
  });
});

// ── Service-Logik Tests ────────────────────────────────────────────────────────
// Testen die In-Memory-Logik direkt ohne HTTP-Layer.
// jest.isolateModules + jest.requireActual gibt jeder it-Funktion ein frisches versions-Array.

describe('M7 — History Service (Logik)', () => {
  let svcCreate: any;
  let svcHistory: any;
  let svcVersion: any;
  let svcDiff: any;

  beforeEach(() => {
    jest.isolateModules(() => {
      const svc = jest.requireActual('../services/history/history.service');
      svcCreate  = svc.createVersion;
      svcHistory = svc.getHistory;
      svcVersion = svc.getVersion;
      svcDiff    = svc.getDiff;
    });
  });

  it('vergibt innerhalb einer Session aufsteigende Versionsnummern (1, 2, 3 ...)', () => {
    svcCreate('s1', 'v1', 'user');
    svcCreate('s1', 'v2', 'user');
    svcCreate('s1', 'v3', 'user');

    const numbers = svcHistory('s1').map((v: any) => v.versionNumber);
    expect(numbers).toEqual([1, 2, 3]);
  });

  it('zwei Sessions haben unabhängige Versionszähler — Session B startet bei 1, nicht bei 2', () => {
    svcCreate('session-A', 'inhalt', 'user');
    svcCreate('session-B', 'inhalt', 'user');

    expect(svcHistory('session-A')[0].versionNumber).toBe(1);
    expect(svcHistory('session-B')[0].versionNumber).toBe(1);
  });

  it('getHistory gibt ausschließlich Versionen der angefragten Session zurück', () => {
    svcCreate('session-A', 'A-Inhalt', 'user');
    svcCreate('session-B', 'B-Inhalt', 'user');

    const histA = svcHistory('session-A');
    expect(histA).toHaveLength(1);
    expect(histA[0].sessionId).toBe('session-A');
  });

  it('gespeicherte Version enthält authorId und createdAt als Date-Objekt', () => {
    const v = svcCreate('session-meta', 'inhalt', 'author-xyz');

    expect(v.authorId).toBe('author-xyz');
    expect(v.createdAt).toBeInstanceOf(Date);
  });

  it('getDiff markiert geänderte Zeilen korrekt mit + und -', () => {
    svcCreate('session-diff', 'Zeile 1\nZeile ALT', 'user');
    svcCreate('session-diff', 'Zeile 1\nZeile NEU', 'user');

    const result = svcDiff('session-diff', 1, 2);
    expect(result?.diff).toContain('- Zeile ALT');
    expect(result?.diff).toContain('+ Zeile NEU');
  });

  it('getDiff enthält nur Zeilen die sich tatsächlich geändert haben, nicht unveränderte', () => {
    svcCreate('session-partial', 'unverändert\nalt', 'user');
    svcCreate('session-partial', 'unverändert\nneu', 'user');

    const result = svcDiff('session-partial', 1, 2);
    // "unverändert" darf nicht im Diff auftauchen
    expect(result?.diff.some((l: string) => l.includes('unverändert'))).toBe(false);
    expect(result?.diff).toContain('- alt');
    expect(result?.diff).toContain('+ neu');
  });

  it('getDiff gibt leeres Array zurück wenn beide Versionen identisch sind', () => {
    svcCreate('session-same', 'identischer Inhalt', 'user');
    svcCreate('session-same', 'identischer Inhalt', 'user');

    const result = svcDiff('session-same', 1, 2);
    expect(result?.diff).toEqual([]);
  });

  it('getDiff gibt undefined zurück wenn eine der Versionen nicht existiert', () => {
    svcCreate('session-miss', 'inhalt', 'user');

    expect(svcDiff('session-miss', 1, 99)).toBeUndefined();
    expect(svcDiff('session-miss', 99, 1)).toBeUndefined();
  });

  it('getVersion gibt undefined zurück wenn die Version nicht existiert', () => {
    expect(svcVersion('session-leer', 1)).toBeUndefined();
  });

  it('getVersion gibt die richtige Version zurück wenn mehrere existieren', () => {
    svcCreate('session-multi', 'erster Stand', 'user');
    svcCreate('session-multi', 'zweiter Stand', 'user');

    const v2 = svcVersion('session-multi', 2);
    expect(v2?.content).toBe('zweiter Stand');
    expect(v2?.versionNumber).toBe(2);
  });
});
