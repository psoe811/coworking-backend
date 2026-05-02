// Zentraler Error-Handler: fängt alle Fehler ab die in Routen mit next(err) weitergegeben werden.
// Registriert als letztes in app.ts — Express erkennt Error-Handler an den genau 4 Parametern.
import { Request, Response, NextFunction } from 'express';

// AppError erweitert den Standard-JavaScript-Error um einen HTTP-Statuscode.
// Services können damit gezielte Fehler werfen:
//   throw Object.assign(new Error('Nicht gefunden'), { statusCode: 404 })
// Ohne statusCode fällt der Handler auf 500 (Interner Serverfehler) zurück.
export interface AppError extends Error { statusCode?: number; }

// Express erkennt diese Funktion als Error-Handler weil sie genau 4 Parameter hat (err, req, res, next).
// _req und _next werden nicht gebraucht, müssen aber deklariert werden damit Express die Signatur erkennt.
export const errorHandler = (err: AppError, _req: Request, res: Response, _next: NextFunction): void => {
  // statusCode aus dem Fehler nehmen — falls keiner gesetzt ist, ist es ein unerwarteter Absturz (500).
  const statusCode = err.statusCode ?? 500;

  // Fehler ins Terminal loggen mit Status-Code, damit Entwickler ihn schnell finden.
  console.error('[Error ' + statusCode + '] ' + err.message);

  // Einheitliches JSON-Format für ALLE Fehler im System.
  // Das Frontend weiß damit immer genau wo es die Fehlermeldung findet.
  res.status(statusCode).json({ error: { message: err.message ?? 'Interner Serverfehler', status: statusCode } });
};
