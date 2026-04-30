import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import { createServer } from 'http';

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

// ── Error Handler ────────────────────────────────────────────────
app.use(errorHandler);

// ── WebSocket Server (Yjs / y-websocket) ─────────────────────────
setupWebSocketServer(httpServer);

// ── Start ─────────────────────────────────────────────────────────
httpServer.listen(PORT, () => {
  console.info(`Server läuft auf http://localhost:${PORT}`);
  console.info(`WebSocket läuft auf ws://localhost:${PORT}/sync`);
});
