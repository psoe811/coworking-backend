import { Router } from 'express';
import { createVersion, getDiff, getHistory, getVersion } from './history.service';

export const historyRoutes = Router();

// GET  /sessions/:id/history              – alle gespeicherten Versionen einer Session auflisten
// GET  /sessions/:id/history/diff         – Diff zwischen zwei Versionen berechnen
// GET  /sessions/:id/history/:version     – einen bestimmten alten Stand laden
// POST /sessions/:id/history              – neue Version manuell anlegen

historyRoutes.get('/sessions/:id/history', async (req, res) => {
    const sessionId = req.params.id;
    const limit  = req.query.limit  !== undefined ? Number(req.query.limit)  : 50;
    const offset = req.query.offset !== undefined ? Number(req.query.offset) : 0;

    if (Number.isNaN(limit) || Number.isNaN(offset) || limit < 1 || offset < 0) {
        return res.status(400).json({ message: 'limit muss ≥ 1 und offset muss ≥ 0 sein' });
    }

    const history = await getHistory(sessionId, limit, offset);
    res.json(history);
});

historyRoutes.get('/sessions/:id/history/diff', async (req, res) => {
    const sessionId = req.params.id;
    const from = Number(req.query.from);
    const to   = Number(req.query.to);

    if (Number.isNaN(from) || Number.isNaN(to)) {
        return res.status(400).json({
            message: 'from und to müssen gültige Versionsnummern sein',
        });
    }

    const diff = await getDiff(sessionId, from, to);

    if (!diff) {
        return res.status(404).json({
            message: 'Versionen für Diff nicht gefunden',
        });
    }

    res.json(diff);
});

historyRoutes.get('/sessions/:id/history/:version', async (req, res) => {
    const sessionId     = req.params.id;
    const versionNumber = Number(req.params.version);

    if (Number.isNaN(versionNumber)) {
        return res.status(400).json({
            message: 'Version muss eine gültige Zahl sein',
        });
    }

    const version = await getVersion(sessionId, versionNumber);

    if (!version) {
        return res.status(404).json({ message: 'Version nicht gefunden' });
    }

    res.json(version);
});

historyRoutes.post('/sessions/:id/history', async (req, res) => {
    const sessionId = req.params.id;

    const version = await createVersion(
        sessionId,
        req.body.content ?? '',
        req.user!.id
    );

    res.status(201).json(version);
});
