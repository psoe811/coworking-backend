import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import { createServer } from 'http';
import { connectDB } from './config/db';
import { connectRedis } from './config/redis';

import { sessionRoutes } from './services/sessions/routes';
import { historyRoutes } from './services/history/routes';
import { commentRoutes } from './services/comments/routes';
import { reviewRoutes } from './services/reviews/routes';
import { authMiddleware } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';
import { setupWebSocketServer } from './services/websocket/controller';

const app = express();
const httpServer = createServer(app);

const PORT = process.env.PORT ?? 3000;

// ── Middleware ───────────────────────────────────────────────────
app.use(cors({ origin: process.env.CORS_ORIGIN ?? '*' }));
app.use(express.json());
app.use(morgan('dev'));

// ── Health-Check (M3) ────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── Auth-Middleware (Platzhalter – wird in M12 durch Projekt 1 ersetzt) ──
app.use('/api', authMiddleware);

// ── API Routes ───────────────────────────────────────────────────
app.use('/api/sessions', sessionRoutes);
app.use('/api', historyRoutes);
app.use('/api', commentRoutes);
app.use('/api', reviewRoutes);

// ── 404 für unbekannte Routen ─────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: { message: 'Route nicht gefunden', status: 404 } });
});

// ── Error Handler ────────────────────────────────────────────────
app.use(errorHandler);

// ── WebSocket Server (Yjs / y-websocket) ─────────────────────────
setupWebSocketServer(httpServer);

// ── Start ─────────────────────────────────────────────────────────
async function start() {
  await connectDB();
  await connectRedis();

  httpServer.listen(PORT, () => {
    console.log(`Server läuft auf Port ${PORT}`);
    console.log(`WebSocket-Sync: ws://localhost:${PORT}/sync`);
  });
}

start().catch(err => {
  console.error('Server konnte nicht starten:', err.message);
  process.exit(1);
});
