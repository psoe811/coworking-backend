// Session-Service: verwaltet Kollaborations-Sessions
import { Router, Request, Response } from 'express';
import { db } from '../../config/db';
import { redis } from '../../config/redis';

export const sessionRoutes = Router();

// POST /sessions ??? neue Session erstellen
sessionRoutes.post('/', async (req: Request, res: Response) => {
    try {
        const { name, created_by } = req.body;

        // Validierung:
        if (!name || !created_by) {
            res.status(400).json({
                error: 'name und created_by sind Pflichtfelder'
            });
            return;
        }

        // Session in PostgreSQL anlegen:
        const sessionResult = await db.query(
            `INSERT INTO sessions (name, created_by) 
       VALUES ($1, $2) 
       RETURNING id, name, created_by, created_at`,
            [name, created_by]
        );

        const session = sessionResult.rows[0];

        // Leeres Dokument f??r diese Session anlegen:
        await db.query(
            `INSERT INTO documents (session_id, version) 
       VALUES ($1, $2)`,
            [session.id, 0]
        );

        console.log(`[Sessions] Neue Session erstellt: ${session.id}`);

        res.status(201).json({
            id: session.id,
            name: session.name,
            created_by: session.created_by,
            created_at: session.created_at
        });

    } catch (error) {
        console.error('[Sessions] Fehler beim Erstellen:', error);
        res.status(500).json({ error: 'Interner Serverfehler' });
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
