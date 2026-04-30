import Redis from 'ioredis';
export const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6379),
  lazyConnect: true,
});
export const connectRedis = async (): Promise<void> => {
  await redis.connect();
  console.info('Redis verbunden');
};
