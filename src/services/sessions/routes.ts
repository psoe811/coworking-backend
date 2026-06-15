// Session-Service: verwaltet Kollaborations-Sessions
import { Router, Request, Response } from 'express';
import { db } from '../../config/db';
import { redis } from '../../config/redis';
import { logger } from '../../config/logger';
import { getReviewCommentsBatch } from '../comments/comments.repository';

export const sessionRoutes = Router();

// POST /sessions — neue Session erstellen
sessionRoutes.post('/', async (req: Request, res: Response) => {
  const { name } = req.body;
  const created_by = req.user!.id;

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

    // Aktive Nutzer aus presence-Keys lesen (Format: presence:{sessionId}:{userId}:{connId}).
    // Ein Nutzer mit mehreren Tabs hat mehrere Keys — Set-Deduplizierung sorgt für Eindeutigkeit.
    const presenceKeys: string[] = [];
    let cursor = '0';
    do {
      const [nextCursor, batch] = await redis.scan(cursor, 'MATCH', `presence:${id}:*`, 'COUNT', 100);
      presenceKeys.push(...batch);
      cursor = nextCursor;
    } while (cursor !== '0');

    const activeUsers = [...new Set(
      presenceKeys.map((key) => key.split(':')[2])
    )];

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
    const result = await db.query(
      `DELETE FROM sessions WHERE id = $1 AND created_by = $2 RETURNING id`,
      [id, requestingUserId]
    );

    if (result.rows.length > 0) {
      // Snapshot löschen — presence-Keys laufen via TTL ab
      await redis.del(`session:${id}:snapshot`);
      logger.info({ sessionId: id }, '[Sessions] Session gelöscht');
      res.status(204).send();
      return;
    }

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

// GET /api/sessions/:id/reviews — Reviews der Session inkl. Kommentare (M23)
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
    // R3: Kommentare aller Reviews in EINER Abfrage laden (kein N+1), über die gemeinsame Kommentar-Schicht (R1/R2/R5).
    const reviewIds = result.rows.map((r: { id: string }) => r.id);
    const commentsByReview = await getReviewCommentsBatch(reviewIds);
    const reviews = result.rows.map((review: { id: string }) => ({
      ...review,
      ...commentsByReview.get(review.id),
    }));
    res.json(reviews);
  } catch (err) {
    logger.error({ err }, '[Sessions] Reviews laden Fehler');
    res.status(500).json({ error: { message: 'Reviews konnten nicht geladen werden', status: 500 } });
  }
});