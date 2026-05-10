// Kommentar-Service: ermöglicht Kommentare direkt an Dokument-Stellen.
// Kommentare sind einer Session zugeordnet und werden dauerhaft in PostgreSQL gespeichert.
// Routen werden in app.ts unter /api eingebunden.
import { Request, Response, Router } from 'express';
import { db } from '../../config/db';

export const commentRoutes = Router();


// POST   /sessions/:id/comments  – neuen Kommentar an einer Stelle anlegen
commentRoutes.post('/sessions/:id/comments', async (req: Request, res: Response) => {
    const { id } = req.params;
    const { content, position } = req.body;
    const author_id = (req as Request & { user?: { id: string }}).user?.id ?? 'dev-user';

    try {
        const result = await db.query(
            `INSERT INTO comments (session_id, author_id, content, position)
            VALUES ($1, $2, $3, $4) RETURNING *`,
            [id, author_id, content, position ?? null]
        );
        res.status(201).json(result.rows[0]);
    } catch(err) {
        res.status(500).json({ error: 'Kommentar konnte nicht gespeichert werden' });
    }
});

// GET    /sessions/:id/comments  – alle Kommentare einer Session abrufen
commentRoutes.get('/sessions/:id/comments', async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
        const result = await db.query(
            `SELECT * FROM comments WHERE session_id = $1 ORDER BY created_at ASC`, [id]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: 'Kommentare konnten nicht abgerufen werden'});
    }
});

// DELETE /comments/:id  – einzelnen Kommentar löschen
commentRoutes.delete('/comments/:id', async (req: Request, res: Response) => {
    const {  id } = req.params;

    try {
        await db.query(`DELETE FROM comments WHERE id = $1`, [id]);
        res.status(204).send();
    } catch (err) {
        res.status(500).json({ error: 'Kommentar konnte nicht gelöscht werden'});
    }
});