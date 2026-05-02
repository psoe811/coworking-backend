import Redis from 'ioredis';

export const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6379),
  lazyConnect: true,
});

export const subscriber = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6379),
  lazyConnect: true,
});

// Kanal-Muster für M4/M5
export const CHANNEL = {
  sessionUpdates: (sessionId: string) => `session:${sessionId}:updates`,
  activeUsers: (sessionId: string) => `session:${sessionId}:active_users`,
};

export const connectRedis = async (): Promise<void> => {
  await redis.connect();
  await subscriber.connect();

  // Nachweis dass Pub/Sub funktioniert
  await subscriber.subscribe('health-check');
  subscriber.on('message', (_channel, message) => {
    if (message === 'ping') console.info('Redis Pub/Sub: ✓');
    subscriber.unsubscribe('health-check');
  });
  await redis.publish('health-check', 'ping');

  console.info('Redis verbunden');
};

