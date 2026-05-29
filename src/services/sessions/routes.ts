// Session-Service: verwaltet Kollaborations-Sessions
import { Router, Request, Response } from 'express';
import { db } from '../../config/db';
import { redis } from '../../config/redis';

export const sessionRoutes = Router();

// POST /sessions ??? neue Session erstellen
sessionRoutes.post('/', async (req: Request, res: Response) => {
    const { name, created_by } = req.body;

    if (!name || !created_by) {
        res.status(400).json({ error: 'name und created_by sind Pflichtfelder' });
        return;
    }

    let client;
    try {
        client = await db.connect();
        await client.query('BEGIN');

        const sessionResult = await client.query(
            `INSERT INTO sessions (name, created_by)
             VALUES ($1, $2)
             RETURNING id, name, created_by, created_at`,
            [name, created_by]
        );
        const session = sessionResult.rows[0];

        await client.query(
            `INSERT INTO documents (session_id, version) VALUES ($1, 0)`,
            [session.id]
        );

        await client.query('COMMIT');

        console.log(`[Sessions] Neue Session erstellt: ${session.id}`);
        res.status(201).json({
            id: session.id,
            name: session.name,
            created_by: session.created_by,
            created_at: session.created_at,
        });
    } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        console.error('[Sessions] Fehler beim Erstellen:', error);
        res.status(500).json({ error: 'Interner Serverfehler' });
    } finally {
        if (client) client.release();
    }
});

// GET /sessions/:id ??? Session abrufen
sessionRoutes.get('/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        // Session aus PostgreSQL lesen:
        const sessionResult = await db.query(
            `SELECT id, name, created_by, created_at 
       FROM sessions 
       WHERE id = $1`,
            [id]
        );

        // Session nicht gefunden:
        if (sessionResult.rows.length === 0) {
            res.status(404).json({ error: 'Session nicht gefunden' });
            return;
        }

        const session = sessionResult.rows[0];

        // Aktive Nutzer aus Redis lesen:
        const activeUsers = await redis.smembers(
            `session:${id}:users`
        );

        console.log(`[Sessions] Session abgerufen: ${id}`);

        res.status(200).json({
            id: session.id,
            name: session.name,
            created_by: session.created_by,
            created_at: session.created_at,
            active_users: activeUsers
        });

    } catch (error) {
        console.error('[Sessions] Fehler beim Abrufen:', error);
        res.status(500).json({ error: 'Interner Serverfehler' });
    }
});

// DELETE /sessions/:id — Session löschen (nur der Ersteller)
// Löscht automatisch via ON DELETE CASCADE: Dokument, Kommentare, Reviews, History
sessionRoutes.delete('/:id', async (req: Request, res: Response) => {
    const { id } = req.params;
    const requestingUserId = req.user?.id ?? 'dev-user';

    try {
        // Erst prüfen ob Session existiert und wer sie erstellt hat
        const sessionResult = await db.query(
            `SELECT id, created_by FROM sessions WHERE id = $1`,
            [id]
        );

        if (sessionResult.rows.length === 0) {
            res.status(404).json({ error: 'Session nicht gefunden' });
            return;
        }

        const session = sessionResult.rows[0];

        // Nur der Ersteller darf löschen
        if (session.created_by !== requestingUserId) {
            res.status(403).json({ error: 'Nur der Ersteller darf die Session löschen' });
            return;
        }

        // Session löschen — ON DELETE CASCADE entfernt alle zugehörigen Daten
        await db.query(`DELETE FROM sessions WHERE id = $1`, [id]);

        // Redis-Einträge für diese Session bereinigen
        const keys = await redis.keys(`session:${id}:*`);
        if (keys.length > 0) await redis.del(...keys);

        console.log(`[Sessions] Session gelöscht: ${id}`);
        res.status(204).send();

    } catch (error) {
        console.error('[Sessions] Fehler beim Löschen:', error);
        res.status(500).json({ error: 'Interner Serverfehler' });
    }
});
