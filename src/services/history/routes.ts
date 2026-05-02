// History-Service: stellt den Versionsverlauf eines Dokuments bereit.
// Jede gespeicherte Version ist ein Snapshot des Dokument-Zustands zu einem bestimmten Zeitpunkt.
// Routen werden in app.ts unter /api eingebunden.
import { Router } from 'express';

export const historyRoutes = Router();

// TODO M7: Versionsverlauf implementieren
// GET  /sessions/:id/history           – alle gespeicherten Versionen einer Session auflisten
// GET  /sessions/:id/history/:version  – einen bestimmten alten Stand laden
