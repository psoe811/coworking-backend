import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';

import { sessionRoutes } from './services/sessions/routes';
import { historyRoutes } from './services/history/routes';
import { commentRoutes } from './services/comments/routes';
import { reviewRoutes } from './services/reviews/routes';
import { authMiddleware } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';

export const app = express();

app.use(cors({ origin: process.env.CORS_ORIGIN ?? '*' }));
app.use(express.json());
app.use(morgan('dev'));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api', authMiddleware);
app.use('/api/sessions', sessionRoutes);
app.use('/api', historyRoutes);
app.use('/api', commentRoutes);
app.use('/api', reviewRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: { message: 'Route nicht gefunden', status: 404 } });
});

app.use(errorHandler);
