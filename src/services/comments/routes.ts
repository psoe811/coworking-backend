// Kommentar-Service: ermöglicht Kommentare direkt an Dokument-Stellen.
// Kommentare sind einer Session zugeordnet und werden dauerhaft in PostgreSQL gespeichert.
// Routen werden in app.ts unter /api eingebunden.
import { Request, Response, Router } from 'express';
import { db } from '../../config/db';
import { logger } from '../../config/logger';
import { broadcastToSession } from '../websocket/controller';

export const commentRoutes = Router();


/**
 * @route   POST /api/sessions/:id/comments
 * @desc    Neuen Kommentar an einer Dokument-Stelle anlegen
 * @param   {string} id - Session-ID (URL-Parameter)
 * @body    {string} content - Inhalt des Kommentars
 * @body    {object} [position] - Position im Dokument { line, character }
 * @returns {201} Neu angelegter Kommentar
 * @returns {400} content fehlt oder ist leer
 * @returns {404} Session nicht gefunden (FK-Violation)
 * @returns {500} Datenbankfehler
 */
commentRoutes.post('/sessions/:id/comments', async (req: Request, res: Response) => {
    const { id } = req.params;
    const { content, position } = req.body;
    const author_id = req.user!.id;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
        res.status(400).json({ error: { message: 'content ist ein Pflichtfeld', status: 400 } });
        return;
    }

    // position ist optional — wenn angegeben muss es { line: number, character: number } sein (≥ 0)
    if (position !== undefined && position !== null) {
        if (
            typeof position !== 'object' ||
            !Number.isInteger(position.line) ||
            !Number.isInteger(position.character) ||
            position.line < 0 ||
            position.character < 0
        ) {
            res.status(400).json({ error: { message: 'position muss { line: number, character: number } mit ganzen Zahlen ≥ 0 sein', status: 400 } });
            return;
        }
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
    } catch (err) {
        // PostgreSQL FK-Violation (23503): Session existiert nicht
        if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === '23503') {
            res.status(404).json({ error: { message: 'Session nicht gefunden', status: 404 } });
            return;
        }
        logger.error({ err, sessionId: id }, '[Comments] Fehler beim Erstellen');
        res.status(500).json({ error: { message: 'Kommentar konnte nicht gespeichert werden', status: 500 } });
    }
});


/**
 * @route   GET /api/sessions/:id/comments
 * @desc    Alle Kommentare einer Session abrufen, sortiert nach Erstellungszeitpunkt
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
        logger.error({ err, sessionId: id }, '[Comments] Fehler beim Abrufen');
        res.status(500).json({ error: { message: 'Kommentare konnten nicht abgerufen werden', status: 500 } });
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
 */
commentRoutes.delete('/comments/:id', async (req: Request, res: Response) => {
    const { id } = req.params;
    const author_id = req.user!.id;

    try {
        // Schritt 1: Prüfen, ob Kommentar existiert (session_id für den Broadcast mitladen)
        const existing = await db.query(
            `SELECT author_id, session_id FROM comments WHERE id = $1`, [id]
        );
        if (existing.rows.length === 0) {
            res.status(404).json({ error: { message: 'Kommentar nicht gefunden', status: 404 } });
            return;
        }

        // Schritt 2: Prüfen, ob anfragender User Autor des Kommentars ist
        if (existing.rows[0].author_id !== author_id) {
            res.status(403).json({ error: { message: 'Keine Berechtigung zum Löschen des Kommentars', status: 403 } });
            return;
        }

        // Schritt 3: Kommentar löschen und alle Clients der Session benachrichtigen
        await db.query(`DELETE FROM comments WHERE id = $1`, [id]);
        broadcastToSession(existing.rows[0].session_id, { type: 'comment_deleted', payload: { id } });
        res.status(204).send();
    } catch (err) {
        logger.error({ err, commentId: id }, '[Comments] Fehler beim Löschen');
        res.status(500).json({ error: { message: 'Kommentar konnte nicht gelöscht werden', status: 500 } });
    }
});
