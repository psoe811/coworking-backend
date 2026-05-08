// History-Service: stellt den Versionsverlauf eines Dokuments bereit.
// Jede gespeicherte Version ist ein Snapshot des Dokument-Zustands zu einem bestimmten Zeitpunkt.
// Routen werden in app.ts unter /api eingebunden.

import { Router } from 'express';
import { createVersion, getDiff, getHistory, getVersion } from './history.service';

export const historyRoutes = Router();

// GET  /sessions/:id/history              – alle gespeicherten Versionen einer Session auflisten
// GET  /sessions/:id/history/diff         – Diff zwischen zwei Versionen berechnen
// GET  /sessions/:id/history/:version     – einen bestimmten alten Stand laden
// POST /sessions/:id/history              – temporär Version speichern / testen

historyRoutes.get('/sessions/:id/history', (req, res) => {
    const sessionId = req.params.id;
    const history = getHistory(sessionId);

    res.json(history);
});

historyRoutes.get('/sessions/:id/history/diff', (req, res) => {
    const sessionId = req.params.id;
    const from = Number(req.query.from);
    const to = Number(req.query.to);

    if (Number.isNaN(from) || Number.isNaN(to)) {
        return res.status(400).json({
            message: 'from und to müssen gültige Versionsnummern sein',
        });
    }

    const diff = getDiff(sessionId, from, to);

    if (!diff) {
        return res.status(404).json({
            message: 'Versionen für Diff nicht gefunden',
        });
    }

    res.json(diff);
});

historyRoutes.get('/sessions/:id/history/:version', (req, res) => {
    const sessionId = req.params.id;
    const versionNumber = Number(req.params.version);

    if (Number.isNaN(versionNumber)) {
        return res.status(400).json({
            message: 'Version muss eine gültige Zahl sein',
        });
    }

    const version = getVersion(sessionId, versionNumber);

    if (!version) {
        return res.status(404).json({
            message: 'Version nicht gefunden',
        });
    }

    res.json(version);
});

historyRoutes.post('/sessions/:id/history', (req, res) => {
    const sessionId = req.params.id;

    const version = createVersion(
        sessionId,
        req.body.content ?? '',
        req.body.authorId ?? 'mock-user'
    );

    res.status(201).json(version);
});
