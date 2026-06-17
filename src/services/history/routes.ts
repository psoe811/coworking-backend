import { Router, Request, Response, NextFunction } from 'express';
import { createVersion, getDiff, getHistory, getVersion } from './history.service';
import { requireSessionMember, requireModelEditor } from '../../middleware/authorization';

export const historyRoutes = Router();

// GET  /sessions/:id/history              – alle gespeicherten Versionen einer Session auflisten
// GET  /sessions/:id/history/diff         – Diff zwischen zwei Versionen berechnen
// GET  /sessions/:id/history/:version     – einen bestimmten alten Stand laden
// POST /sessions/:id/history              – neue Version manuell anlegen

historyRoutes.get('/sessions/:id/history', requireSessionMember, async (req: Request, res: Response, next: NextFunction) => {
    const sessionId = req.params.id;
    const MAX_LIMIT = 200;
    const limit  = req.query.limit  !== undefined ? Number(req.query.limit)  : 50;
    const offset = req.query.offset !== undefined ? Number(req.query.offset) : 0;

    if (Number.isNaN(limit) || Number.isNaN(offset) || limit < 1 || offset < 0 || limit > MAX_LIMIT) {
        res.status(400).json({ error: { message: `limit muss zwischen 1 und ${MAX_LIMIT} liegen, offset muss ≥ 0 sein`, status: 400 } });
        return;
    }

    try {
        const history = await getHistory(sessionId, limit, offset);
        res.json(history);
    } catch (err) {
        next(err);
    }
});

historyRoutes.get('/sessions/:id/history/diff', requireSessionMember, async (req: Request, res: Response, next: NextFunction) => {
    const sessionId = req.params.id;
    const from = Number(req.query.from);
    const to   = Number(req.query.to);

    if (!req.query.from || !req.query.to || Number.isNaN(from) || Number.isNaN(to)) {
        res.status(400).json({ error: { message: 'from und to müssen gültige Versionsnummern sein', status: 400 } });
        return;
    }

    try {
        const diff = await getDiff(sessionId, from, to);

        if (!diff) {
            res.status(404).json({ error: { message: 'Versionen für Diff nicht gefunden', status: 404 } });
            return;
        }

        res.json(diff);
    } catch (err) {
        next(err);
    }
});

historyRoutes.get('/sessions/:id/history/:version', requireSessionMember, async (req: Request, res: Response, next: NextFunction) => {
    const sessionId     = req.params.id;
    const versionNumber = Number(req.params.version);

    if (Number.isNaN(versionNumber)) {
        res.status(400).json({ error: { message: 'Version muss eine gültige Zahl sein', status: 400 } });
        return;
    }

    try {
        const version = await getVersion(sessionId, versionNumber);

        if (!version) {
            res.status(404).json({ error: { message: 'Version nicht gefunden', status: 404 } });
            return;
        }

        res.json(version);
    } catch (err) {
        next(err);
    }
});

historyRoutes.post('/sessions/:id/history', requireModelEditor, async (req: Request, res: Response, next: NextFunction) => {
    const sessionId = req.params.id;
    const content: string = typeof req.body.content === 'string' ? req.body.content : '';

    if (content.trim().length === 0) {
        res.status(400).json({ error: { message: 'content darf nicht leer sein', status: 400 } });
        return;
    }

    try {
        const version = await createVersion(sessionId, content, req.user!.id);
        res.status(201).json(version);
    } catch (err) {
        next(err);
    }
});
