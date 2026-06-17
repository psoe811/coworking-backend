// Punkt 3 — Nachlesbarer Change-Feed: Lese-Endpunkt (rein additiv).
import { Router, Request, Response, NextFunction } from 'express';
import { getChanges, getLastVisit } from './changelog.service';
import { requireSessionMember } from '../../middleware/authorization';

export const changelogRoutes = Router();

// N1: nur Mitglieder der Session dürfen den Change-Feed lesen.

/**
 * @route GET /api/sessions/:id/changes
 * @query {string} [since]            — nur Änderungen nach diesem ISO-Zeitpunkt
 * @query {bool}   [since_last_visit] — statt `since` den letzten Besuch des Nutzers verwenden
 * @query {int}    [limit=50] [offset=0]
 * @desc  Persistente Schicht-2-Änderungen (ChangeRecord-Form), neueste zuerst.
 */
changelogRoutes.get('/sessions/:id/changes', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params;

    const limit = Math.min(Math.max(Number(req.query.limit ?? 50), 1), 200);
    const offset = Math.max(Number(req.query.offset ?? 0), 0);
    if (!Number.isFinite(limit) || !Number.isFinite(offset)) {
      res.status(400).json({ error: { message: 'limit/offset müssen Zahlen sein', status: 400 } });
      return;
    }

    let since = typeof req.query.since === 'string' ? req.query.since : undefined;
    if (req.query.since_last_visit === 'true') {
      since = (await getLastVisit(id, req.user!.id)) ?? undefined;
    }

    res.json(await getChanges(id, { since, limit, offset }));
  } catch (err) {
    next(err);
  }
});
