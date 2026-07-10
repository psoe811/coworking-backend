// Punkt 2 — Persistente Teilnehmer-Bindung.
// Hält die Brücke Yjs-ClientID → echter Nutzer dauerhaft (aus den Awareness-States).
// Die REST-Lese-Endpunkte (participants/authorship/presence) wurden entfernt — das FE
// bezieht Präsenz/Autorschaft direkt aus der Yjs-Awareness. recordParticipants bleibt,
// weil der WS-Controller die Tabelle session_participants weiter befüllt.
// Importiert nur db → kein Controller-Import (kein Zirkelimport).
import { db } from '../../config/db';
import { logger } from '../../config/logger';

// Drosselung: nicht bei jeder Cursor-Bewegung in die DB schreiben, nur bei neuer/geänderter
// Bindung bzw. alle RECORD_TTL_MS (last_seen_at auffrischen).
const RECORD_TTL_MS = Number(process.env.PARTICIPANTS_RECORD_MS ?? 60_000);
const recorded = new Map<string, { userId: string; at: number }>();

/**
 * Schreibt/aktualisiert die ClientID→Nutzer-Bindungen aus den Awareness-States.
 * Defensiv: wirft nie (Awareness darf den Sync nie stören).
 */
export async function recordParticipants(
  sessionId: string,
  states: Map<number, unknown>,
  now: number = Date.now(),
): Promise<void> {
  try {
    for (const [clientId, st] of states) {
      const u = (st as { user?: { id?: string | number; name?: string; color?: string } })?.user;
      if (!u?.id) continue;
      const userId = String(u.id);
      const key = `${sessionId}:${clientId}`;
      const prev = recorded.get(key);
      if (prev && prev.userId === userId && now - prev.at < RECORD_TTL_MS) continue; // gedrosselt
      recorded.set(key, { userId, at: now });
      await db.query(
        `INSERT INTO session_participants (session_id, client_id, user_id, name, color, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (session_id, client_id)
         DO UPDATE SET user_id = EXCLUDED.user_id, name = EXCLUDED.name,
                       color = EXCLUDED.color, last_seen_at = NOW()`,
        [sessionId, clientId, userId, u.name ?? null, u.color ?? null],
      );
    }
  } catch (err) {
    logger.error({ err, sessionId }, '[Participants] recordParticipants Fehler (ignoriert)');
  }
}
