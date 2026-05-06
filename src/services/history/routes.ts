// History-Service: stellt den Versionsverlauf eines Dokuments bereit.
// Jede gespeicherte Version ist ein Snapshot des Dokument-Zustands zu einem bestimmten Zeitpunkt.
// Routen werden in app.ts unter /api eingebunden.
import { Router } from 'express';
import { createVersion, getHistory, getVersion } from './history.service';
export const historyRoutes = Router();

// TODO M7: Versionsverlauf implementieren
// GET  /sessions/:id/history           – alle gespeicherten Versionen einer Session auflisten
// GET  /sessions/:id/history/:version  – einen bestimmten alten Stand laden
historyRoutes.get('/sessions/:id/history', (req, res) => {
    const sessionId = req.params.id;

    const history = getHistory(sessionId);

    res.json(history);
});

historyRoutes.get('/sessions/:id/history/:version', (req, res) => {
    const sessionId = req.params.id;
    const versionNumber = Number(req.params.version);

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