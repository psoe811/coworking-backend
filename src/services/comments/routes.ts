// Kommentar-Service: ermöglicht Kommentare direkt an Dokument-Stellen.
// Kommentare sind einer Session zugeordnet und werden dauerhaft in PostgreSQL gespeichert.
// Routen werden in app.ts unter /api eingebunden.
import { Request, Response, Router } from 'express';
import { db } from '../../config/db';
import { broadcastToSession } from '../websocket/controller';

export const commentRoutes = Router();


/**
 * @route   POST /api/sessions/:id/comments
 * @desc    Neuen Kommentar an einer Dokumemt-Stelle anlegen
 *          Nach erfolgreichem Speichern wird der Kommentar über Redis Pub/Sub
 *          an alle WebSocket-Clients der Session gesendet
 * @param   {string} id - Session-ID (URL-Parameter)
 * @body    {string} content - Inhalt des Kommentars
 * @body    {object} [position] - Position im Dokument { line, character }
 * @returns {201} Neu angelegter Kommentar
 * @returns {500} Datenbankfehler
 * @todo    M12: 'dev-user'-Fallback durch echte Auth-Middleware ersetzen
 */
commentRoutes.post('/sessions/:id/comments', async (req: Request, res: Response) => {
    const { id } = req.params;
    const { content, position } = req.body;
    const author_id = req.user?.id ?? 'dev-user';

    if (!content || content.trim().length === 0) {
        res.status(400).json({ error: 'content ist ein Pflichtfeld' });
        return;
    }

    try {
        const result = await db.query(
            `INSERT INTO comments (session_id, author_id, content, position)
            VALUES ($1, $2, $3, $4)
            RETURNING id, session_id, author_id, content, position, created_at`,
            [id, author_id, content, position ?? null]
        );

        const newComment = result.rows[0];
        broadcastToSession(id, { type: 'new_comment', payload: newComment });
        res.status(201).json(newComment);
    } catch(err) {
        console.error('POST Fehler:', err);
        res.status(500).json({ error: 'Kommentar konnte nicht gespeichert werden' });
    }
});


/**
 * @route   GET /api/sessions/:id/comments
 * @desc    Alle Kommentare einer Session abbrufen, sortiert nach Erstellungszeitpunkt
 * @param   {string} id - Session-ID (URL-Parameter)
 * @returns {200} Array aller Kommentare der Session (leer wenn keine vorhanden)
 * @returns {500} Datenbankfehler
 */
commentRoutes.get('/sessions/:id/comments', async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
        const result = await db.query(
            `SELECT id, session_id, author_id, content, position, created_at
             FROM comments WHERE session_id = $1 ORDER BY created_at ASC`, [id]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: 'Kommentare konnten nicht abgerufen werden'});
    }
});

/**
 * @route   DELETE /api/comments/:id
 * @desc    Einzelnen Kommentar löschen. Nur der Autor des Kommentars darf ihn löschen
 * @param   {string} id - Kommentar-ID (URL-Parameter)
 * @returns {204} Erfolgreich gelöscht, kein Inhalt
 * @returns {403} Anfragender User ist nicht der Autor
 * @returns {404} Kommentar nicht gefunden
 * @returns {500} Datenbankfehler
 * @todo    M12: 'dev-user'-Fallback durch echte Auth-Middleware ersetzen
 */
commentRoutes.delete('/comments/:id', async (req: Request, res: Response) => {
    const {  id } = req.params; // Kommentar-ID aus URL extrahieren

    // Aktuell eingeloggten User ermitteln
    // Fallback 'dev-user' -> TODO M12 (Auth)
    const author_id = req.user?.id ?? 'dev-user';

    try {

        // Schritt 1: Prüfen, ob Kommentar existiert
        const existing = await db.query(
            `SELECT author_id FROM comments WHERE id = $1`, [id]
        );
        // Kommentar nicht gefunden (404)
        if (existing.rows.length === 0) {
            res.status(404).json({ error: 'Kommentar nicht gefunden'});
            return;
        }

        // Schritt 2: Prüfen, ob anfragender User Autor des Kommentars ist
        // Fremde Kommentare dürfen nicht gelöscht werden (403)
        if (existing.rows[0].author_id !== author_id) {
            res.status(403).json({ error:'Keine Berechtigung zum Löschen des Kommentars'});
            return;
        }

        // Schritt 3: Wenn Kommentar existiert und User Autor des Kommentars ist -> Kommentar löschen
        await db.query(`DELETE FROM comments WHERE id = $1`, [id]);
        
        res.status(204).send(); // Erfolgreich gelöscht (204), kein Inhalt zurück
    } catch (err) {
        res.status(500).json({ error: 'Kommentar konnte nicht gelöscht werden'});
    }
});