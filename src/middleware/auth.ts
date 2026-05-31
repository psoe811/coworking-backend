import { Request, Response, NextFunction } from 'express';
import { AuthUser } from '../types/auth';

// ── Adapter ──────────────────────────────────────────────────────────────────
// Einzige Stelle die angepasst werden muss sobald Projekt 1 ihr Response-Format nennt.
// Alle gängigen Feldnamen sind als Alternativen hinterlegt (??-Kette).
function mapToAuthUser(raw: unknown): AuthUser {
  const r = raw as Record<string, unknown>;
  return {
    id:   String(r.userId   ?? r.sub         ?? r.id       ?? 'unknown'),
    name: String(r.name     ?? r.displayName ?? r.username ?? 'Unbekannt'),
  };
}

// Validiert einen Token gegen AUTH_SERVICE_URL.
// Gibt null zurück wenn der Token ungültig oder abgelaufen ist.
export async function validateToken(token: string, serviceUrl: string): Promise<AuthUser | null> {
  try {
    const response = await fetch(serviceUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(3000), // max 3s — danach 401 statt ewig hängen
    });
    if (!response.ok) return null;
    return mapToAuthUser(await response.json());
  } catch {
    return null;
  }
}

const DEV_USER: AuthUser = { id: 'dev-user', name: 'Dev User' };

// ── Middleware ────────────────────────────────────────────────────────────────
// Ohne AUTH_SERVICE_URL (Entwicklung/Test): Fallback-Nutzer, keine 401.
// Mit AUTH_SERVICE_URL (Produktion): Bearer-Token aus Authorization-Header validieren.
export const authMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const serviceUrl = process.env.AUTH_SERVICE_URL;

  if (!serviceUrl) {
    req.user = DEV_USER;
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: { message: 'Kein Token angegeben', status: 401 } });
    return;
  }

  const token = authHeader.slice(7);
  const user = await validateToken(token, serviceUrl);

  if (!user) {
    res.status(401).json({ error: { message: 'Ungültiger oder abgelaufener Token', status: 401 } });
    return;
  }

  req.user = user;
  next();
};
