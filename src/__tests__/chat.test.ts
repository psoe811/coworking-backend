// WP3 — Chat-Tests. DB/Redis gemockt; broadcastToSession → redis.publish.
import request from 'supertest';
import { redis } from '../config/redis';

jest.mock('../config/db', () => ({ db: { query: jest.fn(), connect: jest.fn() }, connectDB: jest.fn() }));

jest.mock('../config/redis', () => ({
  redis: {
    publish: jest.fn().mockResolvedValue(1),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    getBuffer: jest.fn().mockResolvedValue(null),
    scan: jest.fn().mockResolvedValue(['0', []]),
    sadd: jest.fn(), srem: jest.fn(), smembers: jest.fn().mockResolvedValue([]), ping: jest.fn(),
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
    expect(res.body.userId).toBe('dev-user');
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
});
