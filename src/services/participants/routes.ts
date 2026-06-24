// Punkt 2 — Autorschaft: Lese-Endpunkte (rein additiv).
import { Router, Request, Response, NextFunction } from 'express';
import { getParticipants, getAuthorship, getPresence } from './participants.service';
import { requireSessionMember } from '../../middleware/authorization';

export const participantRoutes = Router();

// N1: nur Mitglieder der Session dürfen die Autorschaftsdaten lesen.

/**
 * @route GET /api/sessions/:id/participants
 * @desc  Mapping ClientID → Nutzer (FE bestimmt damit pro Zeichen den Autor).
 */
participantRoutes.get('/sessions/:id/participants', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json(await getParticipants(req.params.id));
  } catch (err) {
    next(err);
  }
});

/**
 * @route GET /api/sessions/:id/authorship
 * @desc  Vom Server abgeleitete Autoren-Bereiche [{ from, to, userId, name?, color? }].
 */
participantRoutes.get('/sessions/:id/authorship', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json(await getAuthorship(req.params.id));
  } catch (err) {
    next(err);
  }
});

/**
 * @route GET /api/sessions/:id/presence
 * @desc  C2 — aktueller Cursor/Selektion je verbundenem Nutzer (aus dem Live-Doc; leer wenn nicht geladen).
 */
participantRoutes.get('/sessions/:id/presence', requireSessionMember, (req: Request, res: Response): void => {
  res.json(getPresence(req.params.id));
});
