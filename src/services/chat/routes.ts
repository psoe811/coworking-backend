// WP3 — leichtgewichtiger Session-Chat (synchrone Begleitkommunikation, Heuristik H1).
// v1 flüchtig: die Nachricht wird nur an gerade Verbundene gebroadcastet (wie die anderen WS-Events).
// Persistenz (Tabelle chat_messages) ist ein optionales Follow-up.
import { Router, Request, Response } from 'express';
import { broadcastToSession } from '../websocket/controller';
import { requireSessionMember } from '../../middleware/authorization';

export const chatRoutes = Router();

/**
 * @route POST /api/sessions/:id/chat
 * @body  {string} content
 * @desc  Broadcastet ein `chat.message`-WS-Event an alle Verbundenen der Session.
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
  broadcastToSession(id, { type: 'chat.message', payload: message });
  res.status(200).json(message);
});
