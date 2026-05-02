// Authentifizierungs-Middleware: läuft vor jeder /api-Route (registriert in app.ts).
// Middleware-Muster: (req, res, next) — Funktion liest/verändert die Anfrage, ruft dann next()
// um die Anfrage an die nächste Funktion in der Kette weiterzugeben.
import { Request, Response, NextFunction } from 'express';

// TODO M12: echte Token-Validierung gegen Projekt 1 / CAS
// Aktuell: Platzhalter — jede Anfrage gilt automatisch als eingeloggt.
// Ziel M12: Bearer-Token aus dem Authorization-Header lesen, gegen Projekt-1-Auth validieren,
// und dann die echte User-ID + Name ins req.user-Objekt schreiben.
export const authMiddleware = (req: Request, _res: Response, next: NextFunction): void => {
  // Hängt einen festen Dummy-Nutzer an das Request-Objekt.
  // Alle nachfolgenden Route-Handler können über req.user auf den eingeloggten Nutzer zugreifen.
  (req as Request & { user?: { id: string; name: string } }).user = { id: 'dev-user', name: 'Dev User' };

  // next() übergibt die Anfrage an den nächsten Handler — ohne diesen Aufruf hängt die Anfrage.
  next();
};
