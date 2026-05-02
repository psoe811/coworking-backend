// Express-App-Konfiguration: Middleware-Kette und Routen.
// Bewusst getrennt von index.ts, damit Tests (Jest/supertest) die App direkt importieren können
// ohne einen echten Server zu starten.
import 'dotenv/config'; // lädt .env-Datei als erstes, damit alle Umgebungsvariablen verfügbar sind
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

// ── Middleware ────────────────────────────────────────────────────────────────
// Middleware läuft bei JEDER Anfrage in dieser Reihenfolge durch, bevor die Route antwortet.

// CORS: erlaubt Anfragen aus dem Browser (andere Domain/Port).
// Ohne diesen Header blockiert der Browser die Antwort aus Sicherheitsgründen.
app.use(cors({ origin: process.env.CORS_ORIGIN ?? '*' }));

// Parst den Request-Body als JSON — ohne das ist req.body immer undefined.
app.use(express.json());

// Loggt jede Anfrage ins Terminal (Methode, Pfad, Status, Dauer). Nur für Entwicklung.
app.use(morgan('dev'));

// ── Öffentliche Routen (ohne Auth) ───────────────────────────────────────────

// Health-Check: antwortet sofort ohne Auth-Prüfung.
// Wird von Docker und Monitoring-Tools genutzt um zu prüfen ob der Server läuft.
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── Geschützte API-Routen (mit Auth) ─────────────────────────────────────────

// authMiddleware läuft vor ALLEN /api-Routen — zentrale Authentifizierung an einer Stelle.
// Jede Route darunter kann davon ausgehen, dass req.user gesetzt ist.
app.use('/api', authMiddleware);
app.use('/api/sessions', sessionRoutes);
app.use('/api', historyRoutes);
app.use('/api', commentRoutes);
app.use('/api', reviewRoutes);

// ── Fehlerbehandlung ──────────────────────────────────────────────────────────

// 404-Handler: greift wenn keine der obigen Routen gepasst hat.
// Muss NACH allen Routen stehen, sonst würde er Anfragen abfangen bevor die Routen sie sehen.
app.use((_req, res) => {
  res.status(404).json({ error: { message: 'Route nicht gefunden', status: 404 } });
});

// Zentraler Error-Handler: fängt alle Fehler auf die in Routen mit next(err) weitergegeben werden.
// Muss als LETZTES stehen — Express erkennt Error-Handler an den genau 4 Parametern (err, req, res, next).
app.use(errorHandler);
