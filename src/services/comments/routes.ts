// Kommentar-Service: ermöglicht Kommentare direkt an Dokument-Stellen.
// Kommentare sind einer Session zugeordnet und werden dauerhaft in PostgreSQL gespeichert.
// Routen werden in app.ts unter /api eingebunden.
import { Router } from 'express';

export const commentRoutes = Router();

// TODO M8: Kommentar-Service implementieren
// POST   /sessions/:id/comments  – neuen Kommentar an einer Stelle anlegen
// GET    /sessions/:id/comments  – alle Kommentare einer Session abrufen
// DELETE /comments/:id           – einzelnen Kommentar löschen
