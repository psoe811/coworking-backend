// WP3 — Session-Chat (synchrone Begleitkommunikation, Heuristik H1).
// C5: zusätzlich persistent (Tabelle chat_messages) — Live-Broadcast + nachladbarer Verlauf.
import { Router, Request, Response, NextFunction } from 'express';
import { broadcastToSession } from '../websocket/controller';
import { requireSessionMember } from '../../middleware/authorization';
import { db } from '../../config/db';
import { logger } from '../../config/logger';

export const chatRoutes = Router();

/**
 * @route POST /api/sessions/:id/chat
 * @body  {string} content
 * @desc  Broadcastet ein `chat.message`-WS-Event UND persistiert die Nachricht.
 * @returns {200} gesendete Nachricht · {400} content fehlt · {403} kein Mitglied
 */
chatRoutes.post('/sessions/:id/chat', requireSessionMember, (req: Request, res: Response): void => {
  const { id } = req.params;
  const { content } = req.body;

  if (!content || typeof content !== 'string' || content.trim().length === 0) {
    res.status(400).json({ error: { message: 'content ist ein Pflichtfeld', status: 400 } });
    return;
  }

  const message = {
    sessionId: id,
    userId: req.user!.id,
    content: content.trim(),
    created_at: new Date().toISOString(),
  };

  // Persistenz best-effort (stört den Live-Chat nie). Promise.resolve macht es mock-/undefined-sicher.
  void Promise.resolve(
    db.query(`INSERT INTO chat_messages (session_id, user_id, content) VALUES ($1, $2, $3)`, [id, message.userId, message.content]),
  ).catch((err) => logger.error({ err, sessionId: id }, '[Chat] Persistenz Fehler'));

  broadcastToSession(id, { type: 'chat.message', payload: message });
  res.status(200).json(message);
});

/**
 * @route GET /api/sessions/:id/chat?limit=50&offset=0
 * @desc  Chat-Verlauf der Session (neueste zuerst).
 */
chatRoutes.get('/sessions/:id/chat', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit ?? 50), 1), 200);
    const offset = Math.max(Number(req.query.offset ?? 0), 0);
    const { rows } = await db.query(
      `SELECT id, session_id AS "sessionId", user_id AS "userId", content, created_at
       FROM chat_messages WHERE session_id = $1
       ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [req.params.id, limit, offset],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});
