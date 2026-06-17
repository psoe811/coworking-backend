import { Request, Response, NextFunction, RequestHandler } from 'express';
import { db } from '../config/db';

// N1 — Autorisierung: Prüft ob ein User zu einer Session gehört.
// Dev-Modus (kein AUTH_SERVICE_URL): gibt immer true zurück → kein Block.

export async function checkSessionMembership(userId: string, sessionId: string): Promise<boolean> {
  if (!process.env.AUTH_SERVICE_URL) return true;
  const { rows } = await db.query(
    'SELECT 1 FROM session_members WHERE session_id = $1 AND user_id = $2',
    [sessionId, userId]
  );
  return rows.length > 0;
}

export async function checkSessionOwner(userId: string, sessionId: string): Promise<boolean> {
  if (!process.env.AUTH_SERVICE_URL) return true;
  const { rows } = await db.query(
    `SELECT 1 FROM session_members WHERE session_id = $1 AND user_id = $2 AND role = 'owner'`,
    [sessionId, userId]
  );
  return rows.length > 0;
}

// Middleware für Routen wo req.params.id die Session-UUID ist.
export const requireSessionMember: RequestHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!await checkSessionMembership(req.user!.id, req.params.id)) {
      res.status(403).json({ error: { message: 'Kein Mitglied dieser Session', status: 403 } });
      return;
    }
    next();
  } catch (err) {
    next(err);
  }
};
