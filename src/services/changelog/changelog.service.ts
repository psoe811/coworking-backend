// Punkt 3 — Nachlesbarer Change-Feed.
// Persistiert die (bereits gedrosselten) Schicht-2-Events zusätzlich zum Broadcast und
// liefert sie chronologisch zum Nachladen. Importiert nur db/Typen → kein Zirkelimport.
import { db } from '../../config/db';
import { logger } from '../../config/logger';
import { AwarenessEvent, ChangeRecord } from '../collaboration/awareness.types';

export type ChangeEntry = ChangeRecord & { severity?: 'info' | 'warning' };

/**
 * Schreibt ein Awareness-Event (change_awareness | semantic_conflict) ins change_log.
 * Defensiv: wirft nie (darf den Broadcast/Sync nie stören).
 */
export async function appendChangeLog(sessionId: string, event: AwarenessEvent): Promise<void> {
  try {
    const p = event.payload;
    const severity = event.type === 'semantic_conflict' ? event.payload.severity : null;
    await db.query(
      `INSERT INTO change_log (session_id, who_user_id, who_name, what, where_index, where_length, severity, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()))`,
      [sessionId, p.who.userId, p.who.name ?? null, p.what, p.where.index, p.where.length, severity, p.when ?? null],
    );
  } catch (err) {
    logger.error({ err, sessionId }, '[ChangeLog] appendChangeLog Fehler (ignoriert)');
  }
}

interface ChangeRow {
  who_user_id: string;
  who_name: string | null;
  what: ChangeRecord['what'];
  where_index: number;
  where_length: number;
  severity: 'info' | 'warning' | null;
  created_at: Date | string;
}

function toEntry(sessionId: string, r: ChangeRow): ChangeEntry {
  const entry: ChangeEntry = {
    sessionId,
    who: { userId: r.who_user_id, name: r.who_name ?? undefined },
    what: r.what,
    where: { index: r.where_index, length: r.where_length },
    when: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  };
  if (r.severity) entry.severity = r.severity;
  return entry;
}

/** Änderungen einer Session, neueste zuerst; optional ab Zeitpunkt `since` (ISO). */
export async function getChanges(
  sessionId: string,
  opts: { since?: string; limit?: number; offset?: number } = {},
): Promise<ChangeEntry[]> {
  const params: unknown[] = [sessionId];
  let where = 'session_id = $1';
  if (opts.since) {
    params.push(opts.since);
    where += ` AND created_at > $${params.length}::timestamptz`;
  }
  params.push(opts.limit ?? 50);
  const limIdx = params.length;
  params.push(opts.offset ?? 0);
  const offIdx = params.length;
  const { rows } = await db.query(
    `SELECT who_user_id, who_name, what, where_index, where_length, severity, created_at
     FROM change_log WHERE ${where}
     ORDER BY created_at DESC LIMIT $${limIdx} OFFSET $${offIdx}`,
    params,
  );
  return rows.map((r: ChangeRow) => toEntry(sessionId, r));
}

/** Letzter Besuchszeitpunkt eines Nutzers (für ?since_last_visit), nutzt das vorhandene session_views. */
export async function getLastVisit(sessionId: string, userId: string): Promise<string | null> {
  const { rows } = await db.query(
    'SELECT last_seen_at FROM session_views WHERE session_id = $1 AND user_id = $2',
    [sessionId, userId],
  );
  const v = rows[0]?.last_seen_at as Date | string | undefined;
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}
