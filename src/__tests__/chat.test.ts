// WP3 — Chat-Tests. DB/Redis gemockt; broadcastToSession → redis.publish.
import request from 'supertest';
import { redis } from '../config/redis';
import { db } from '../config/db';

jest.mock('../config/db', () => ({ db: { query: jest.fn(), connect: jest.fn() }, connectDB: jest.fn() }));

jest.mock('../config/redis', () => ({
  redis: {
    publish: jest.fn().mockResolvedValue(1),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    getBuffer: jest.fn().mockResolvedValue(null),
    scan: jest.fn().mockResolvedValue(['0', []]),
    ping: jest.fn(),
  },
  connectRedis: jest.fn().mockResolvedValue(undefined),
  subscriber: { subscribe: jest.fn().mockResolvedValue(undefined), on: jest.fn(), unsubscribe: jest.fn() },
}));

import { app } from '../app';

beforeEach(() => jest.clearAllMocks());

describe('WP3 — Session-Chat', () => {
  it('POST /api/sessions/:id/chat → 200 und broadcastet chat.message', async () => {
    const res = await request(app).post('/api/sessions/s1/chat').send({ content: 'hallo team' });
    expect(res.status).toBe(200);
    expect(res.body.content).toBe('hallo team');
    expect(res.body.user_id).toBe('dev-user');
    // broadcastToSession → redis.publish auf den Session-Kanal
    expect(redis.publish as jest.Mock).toHaveBeenCalledWith(
      'session:s1:events',
      expect.stringContaining('chat.message'),
    );
  });

  it('POST /api/sessions/:id/chat → 400 ohne content', async () => {
    const res = await request(app).post('/api/sessions/s1/chat').send({});
    expect(res.status).toBe(400);
  });

  it('GET /api/sessions/:id/chat → 200 mit Verlauf (C5)', async () => {
    (db.query as jest.Mock).mockResolvedValueOnce({ rows: [
      { id: 'm1', session_id: 's1', user_id: 'dev-user', content: 'hallo', created_at: new Date('2026-06-17T10:00:00.000Z') },
    ] });
    const res = await request(app).get('/api/sessions/s1/chat');
    expect(res.status).toBe(200);
    expect(res.body[0].content).toBe('hallo');
  });
});
