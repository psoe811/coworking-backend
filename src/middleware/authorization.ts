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

// ── Abgestufte Rollen (Erweiterung über owner/member hinaus) ───────────────────
// member   = vollwertiger Mitarbeiter (Modell editieren + Feedback)
// reviewer = nur Feedback (Kommentare/Reviews), KEIN Modell-Edit
// viewer   = nur lesen
export type SessionRole = 'owner' | 'member' | 'reviewer' | 'viewer';

// Rolle des Nutzers in der Session (oder null). Dev-Modus (kein AUTH_SERVICE_URL): 'owner' (volle Rechte).
export async function getSessionRole(userId: string, sessionId: string): Promise<SessionRole | null> {
  if (!process.env.AUTH_SERVICE_URL) return 'owner';
  const { rows } = await db.query(
    'SELECT role FROM session_members WHERE session_id = $1 AND user_id = $2',
    [sessionId, userId]
  );
  return (rows[0]?.role as SessionRole) ?? null;
}

// Rechte-Helfer = eine Quelle der Wahrheit für die Berechtigungsmatrix.
export const canEditModel = (role: SessionRole | null): boolean => role === 'owner' || role === 'member';
export const canGiveFeedback = (role: SessionRole | null): boolean =>
  role === 'owner' || role === 'member' || role === 'reviewer';
// Team-intern (interne Kommentare): nur das Team, NICHT reviewer/viewer.
export const canSeeInternal = (role: SessionRole | null): boolean =>
  role === 'owner' || role === 'member';

// Middleware-Fabrik: nur die genannten Rollen, sonst 403. Dev-Modus: durchlassen.
// Setzt voraus, dass req.params.id die Session-UUID ist.
export function requireRole(...allowed: SessionRole[]): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!process.env.AUTH_SERVICE_URL) { next(); return; }
      const role = await getSessionRole(req.user!.id, req.params.id);
      if (!role) {
        res.status(403).json({ error: { message: 'Kein Mitglied dieser Session', status: 403 } });
        return;
      }
      if (!allowed.includes(role)) {
        res.status(403).json({ error: { message: 'Rolle nicht ausreichend für diese Aktion', status: 403 } });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

// Bequeme Vorkonfigurationen für die zwei häufigen Fälle.
export const requireModelEditor: RequestHandler = requireRole('owner', 'member');          // Modell ändern
export const requireFeedback: RequestHandler = requireRole('owner', 'member', 'reviewer');  // Kommentar/Review
