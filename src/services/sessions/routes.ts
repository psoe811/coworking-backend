// Session-Service: verwaltet Kollaborations-Sessions (wer arbeitet gerade woran).
// Routen werden in app.ts unter /api/sessions eingebunden.
// Alle Endpunkte sind durch authMiddleware geschützt — req.user ist immer gesetzt.
import { Router } from 'express';

export const sessionRoutes = Router();

// TODO M5: Session-Endpunkte implementieren
// POST   /sessions          – neue Session erstellen (Dokument + Teilnehmer anlegen)
// GET    /sessions/:id      – eine bestehende Session abrufen
// DELETE /sessions/:id      – Session beenden und Ressourcen freigeben
