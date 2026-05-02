// Peer-Review-Service: ermöglicht strukturiertes gegenseitiges Feedback zwischen Teilnehmern.
// Ein Review wird angefragt, ein anderer Nutzer gibt Feedback darauf.
// Routen werden in app.ts unter /api eingebunden.
import { Router } from 'express';

export const reviewRoutes = Router();

// TODO M9: Peer-Review Service implementieren
// POST /reviews               – neue Review-Anfrage erstellen
// POST /reviews/:id/feedback  – Feedback zu einer bestehenden Review-Anfrage abgeben
// GET  /reviews/:id           – Status und Inhalt eines Reviews abrufen
