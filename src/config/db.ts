import { Pool } from 'pg';
export const db = new Pool({
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  database: process.env.DB_NAME ?? 'projekt5',
  user: process.env.DB_USER ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
});
export const connectDB = async (): Promise<void> => {
  const client = await db.connect();
  console.info('PostgreSQL verbunden');
  client.release();
};
