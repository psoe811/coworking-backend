// Punkt 2 — Autorschaft: reine Ableitung (echtes Y.Doc) + Lese-Endpunkte (DB gemockt).
import * as Y from 'yjs';
import request from 'supertest';

jest.mock('../config/db', () => ({ db: { query: jest.fn(), connect: jest.fn() }, connectDB: jest.fn() }));
jest.mock('../config/redis', () => ({
  redis: { publish: jest.fn(), set: jest.fn(), del: jest.fn(), getBuffer: jest.fn(), scan: jest.fn().mockResolvedValue(['0', []]), ping: jest.fn() },
  connectRedis: jest.fn().mockResolvedValue(undefined),
  subscriber: { subscribe: jest.fn().mockResolvedValue(undefined), on: jest.fn(), unsubscribe: jest.fn() },
}));

import { db } from '../config/db';
import { app } from '../app';
import { deriveAuthorship } from '../services/participants/participants.service';

const mockQuery = db.query as jest.Mock;
beforeEach(() => jest.clearAllMocks());

describe('Punkt 2 — deriveAuthorship (rein, echtes Yjs)', () => {
  it('weist Bereiche den richtigen Autoren zu und fasst benachbarte zusammen', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.getText('content').insert(0, 'AAAA');                       // 0..4 von A
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    b.getText('content').insert(4, 'BBB');                        // 4..7 von B
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    const snapshot = Buffer.from(Y.encodeStateAsUpdate(a));

    const map = new Map([
      [a.clientID, { userId: 'alice', name: 'Alice', color: '#e11' }],
      [b.clientID, { userId: 'bob', name: 'Bob', color: '#1a7' }],
    ]);
    const ranges = deriveAuthorship(snapshot, map);

    expect(ranges).toEqual([
      { from: 0, to: 4, userId: 'alice', name: 'Alice', color: '#e11' },
      { from: 4, to: 7, userId: 'bob', name: 'Bob', color: '#1a7' },
    ]);
  });

  it('fällt auf die ClientID zurück, wenn der Nutzer unbekannt ist', () => {
    const d = new Y.Doc();
    d.getText('content').insert(0, 'hi');
    const ranges = deriveAuthorship(Buffer.from(Y.encodeStateAsUpdate(d)), new Map());
    expect(ranges).toEqual([{ from: 0, to: 2, userId: String(d.clientID), name: undefined, color: undefined }]);
  });
});

describe('Punkt 2 — GET /api/sessions/:id/participants', () => {
  it('liefert das ClientID→Nutzer-Mapping (client_id als Zahl)', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ client_id: '123', user_id: 'alice', name: 'Alice', color: '#e11', last_seen_at: '2026-06-17T10:00:00.000Z' }],
    });
    const res = await request(app).get('/api/sessions/s1/participants');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ client_id: 123, user_id: 'alice', color: '#e11' });
  });
});

describe('Punkt 2 — GET /api/sessions/:id/authorship', () => {
  it('leitet Bereiche aus Snapshot + Mapping ab', async () => {
    const doc = new Y.Doc();
    doc.getText('content').insert(0, 'hallo');
    const snapshot = Buffer.from(Y.encodeStateAsUpdate(doc));
    // getAuthorship (A4): erst getParticipants, dann (kein Live-Doc) documents-Snapshot
    mockQuery
      .mockResolvedValueOnce({ rows: [{ client_id: String(doc.clientID), user_id: 'alice', name: 'Alice', color: '#e11', last_seen_at: 'x' }] })
      .mockResolvedValueOnce({ rows: [{ content_snapshot: snapshot }] });
    const res = await request(app).get('/api/sessions/s1/authorship');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ from: 0, to: 5, userId: 'alice', name: 'Alice', color: '#e11' }]);
  });

  it('liefert [] wenn kein Snapshot existiert', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] })   // getParticipants leer
      .mockResolvedValueOnce({ rows: [] });  // documents: kein Snapshot
    const res = await request(app).get('/api/sessions/s1/authorship');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});
