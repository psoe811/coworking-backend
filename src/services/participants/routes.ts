// Punkt 2 — Autorschaft: Lese-Endpunkte (rein additiv).
import { Router, Request, Response, NextFunction } from 'express';
import { getParticipants, getAuthorship } from './participants.service';

export const participantRoutes = Router();

// TODO(N1): Mitgliedschaft prüfen (requireRole), sobald N1 gemerged ist.

/**
 * @route GET /api/sessions/:id/participants
 * @desc  Mapping ClientID → Nutzer (FE bestimmt damit pro Zeichen den Autor).
 */
participantRoutes.get('/sessions/:id/participants', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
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
participantRoutes.get('/sessions/:id/authorship', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json(await getAuthorship(req.params.id));
  } catch (err) {
    next(err);
  }
});
