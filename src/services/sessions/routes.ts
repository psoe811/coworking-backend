// Session-Service: verwaltet Kollaborations-Sessions
import { Router, Request, Response } from 'express';
import { db } from '../../config/db';
import { redis } from '../../config/redis';
import { logger } from '../../config/logger';

export const sessionRoutes = Router();

// POST /sessions — neue Session erstellen
sessionRoutes.post('/', async (req: Request, res: Response) => {
    const { name } = req.body;
    const created_by = req.user!.id; // Ersteller ist immer der authentifizierte User, nicht ein Body-Wert

    if (!name || typeof name !== 'string' || name.trim().length === 0) {
        res.status(400).json({ error: { message: 'name ist ein Pflichtfeld und muss ein String sein', status: 400 } });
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

        logger.info({ sessionId: session.id }, '[Sessions] Neue Session erstellt');
        res.status(201).json({
            id: session.id,
            name: session.name,
            created_by: session.created_by,
            created_at: session.created_at,
        });
    } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        logger.error({ err: error }, '[Sessions] Fehler beim Erstellen');
        res.status(500).json({ error: { message: 'Interner Serverfehler', status: 500 } });
    } finally {
        if (client) client.release();
    }
});

// GET /sessions/:id — Session abrufen
sessionRoutes.get('/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        const sessionResult = await db.query(
            `SELECT id, name, created_by, created_at
             FROM sessions
             WHERE id = $1`,
            [id]
        );

        if (sessionResult.rows.length === 0) {
            res.status(404).json({ error: { message: 'Session nicht gefunden', status: 404 } });
            return;
        }

        const session = sessionResult.rows[0];
        const activeUsers = await redis.smembers(`session:${id}:users`);

        res.status(200).json({
            id: session.id,
            name: session.name,
            created_by: session.created_by,
            created_at: session.created_at,
            active_users: activeUsers,
        });

    } catch (error) {
        logger.error({ err: error }, '[Sessions] Fehler beim Abrufen');
        res.status(500).json({ error: { message: 'Interner Serverfehler', status: 500 } });
    }
});

// DELETE /sessions/:id — Session löschen (nur der Ersteller)
// Löscht automatisch via ON DELETE CASCADE: Dokument, Kommentare, Reviews, History
sessionRoutes.delete('/:id', async (req: Request, res: Response) => {
    const { id } = req.params;
    const requestingUserId = req.user!.id;

    try {
        // PERF: Existenz-Check und Berechtigung in einer einzigen DELETE-Query prüfen.
        // Im Happy-Path (Ersteller löscht eigene Session) nur 1 DB-Roundtrip statt 2.
        const result = await db.query(
            `DELETE FROM sessions WHERE id = $1 AND created_by = $2 RETURNING id`,
            [id, requestingUserId]
        );

        if (result.rows.length > 0) {
            // Erfolgreich gelöscht — Redis bereinigen und fertig
            await redis.del(
                `session:${id}:users`,
                `session:${id}:snapshot`,
            );
            logger.info({ sessionId: id }, '[Sessions] Session gelöscht');
            res.status(204).send();
            return;
        }

        // 0 Rows gelöscht: entweder nicht gefunden oder keine Berechtigung → unterscheiden
        const existing = await db.query(`SELECT id FROM sessions WHERE id = $1`, [id]);
        if (existing.rows.length === 0) {
            res.status(404).json({ error: { message: 'Session nicht gefunden', status: 404 } });
        } else {
            res.status(403).json({ error: { message: 'Nur der Ersteller darf die Session löschen', status: 403 } });
        }

    } catch (error) {
        logger.error({ err: error }, '[Sessions] Fehler beim Löschen');
        res.status(500).json({ error: { message: 'Interner Serverfehler', status: 500 } });
    }
});

// GET /api/sessions/:id/reviews
sessionRoutes.get('/:id/reviews', async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const result = await db.query(
      `SELECT id, session_id, requester_id, reviewer_id, 
              status, feedback, created_at
       FROM reviews 
       WHERE session_id = $1 
       ORDER BY created_at DESC`,
      [id]
    );

    const reviews = await Promise.all(
      result.rows.map(async (review: Record<string, unknown>) => {
        const comments = await db.query(
          `SELECT id, author_id, content, position, 
                  review_id, created_at, resolved_at
           FROM comments 
           WHERE review_id = $1 
           ORDER BY created_at ASC`,
          [review.id]
        );
        return {
          ...review,
          comments: comments.rows,
          open_comments: comments.rows.filter((c: { resolved_at: string | null }) => !c.resolved_at).length,
          resolved_comments: comments.rows.filter((c: { resolved_at: string | null }) => c.resolved_at).length,
        };
      })
    );

    res.json(reviews);
  } catch (err) {
    logger.error({ err }, '[Sessions] Reviews laden Fehler');
    res.status(500).json({ error: { message: 'Reviews konnten nicht geladen werden', status: 500 } });
  }
});