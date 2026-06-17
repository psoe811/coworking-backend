// M21 — Aufbewahrung & Datenschutz (DSGVO).
// Backend-Logik für: (1) Aufbewahrungsjob (Speicherbegrenzung, Art. 5) und
// (2) nutzerbezogene Anonymisierung (Recht auf Löschung, Art. 17).
import { db } from '../../config/db';
import { logger } from '../../config/logger';

const ANON_PLACEHOLDER = 'deleted-user';

// ── Aufbewahrung (DSGVO Art. 5 — Speicherbegrenzung) ──────────────────────────
// Löscht Sessions ohne Aktivität seit `months` Monaten. Aktivität = documents.updated_at
// (jede Session hat genau ein Dokument). ON DELETE CASCADE räumt documents/comments/
// reviews/history/notifications/session_views automatisch mit auf.
export async function pruneInactiveSessions(months: number): Promise<number> {
  if (!Number.isFinite(months) || months <= 0) {
    throw new Error('months muss eine positive Zahl sein');
  }
  const result = await db.query(
    `DELETE FROM sessions
     WHERE id IN (
       SELECT session_id FROM documents
       WHERE updated_at < NOW() - make_interval(months => $1::int)
     )`,
    [months],
  );
  const deleted = result.rowCount ?? 0;
  logger.info({ months, deleted }, '[M21] Aufbewahrung: inaktive Sessions gelöscht');
  return deleted;
}

// ── Recht auf Löschung (DSGVO Art. 17) ────────────────────────────────────────
// Personenbezogene IDs eines Nutzers projektweit ANONYMISIEREN (statt hart löschen →
// wahrt Threads/History/Referenzen). Persönliche Benachrichtigungen + Präsenz werden entfernt.
// Atomar in einer Transaktion (alles oder nichts).
export interface AnonymizeResult {
  sessions: number;
  comments: number;
  comments_resolved: number;
  reviews_requester: number;
  reviews_reviewer: number;
  history: number;
  notifications_deleted: number;
  session_views_deleted: number;
  session_members_deleted: number;
}

export async function anonymizeUser(userId: string, placeholder: string = ANON_PLACEHOLDER): Promise<AnonymizeResult> {
  if (!userId || userId === placeholder) {
    throw new Error('userId erforderlich und darf nicht der Platzhalter sein');
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const sessions          = await client.query(`UPDATE sessions SET created_by = $2 WHERE created_by = $1`, [userId, placeholder]);
    const comments          = await client.query(`UPDATE comments SET author_id = $2 WHERE author_id = $1`, [userId, placeholder]);
    const commentsResolved  = await client.query(`UPDATE comments SET resolved_by = $2 WHERE resolved_by = $1`, [userId, placeholder]);
    const reviewsRequester  = await client.query(`UPDATE reviews SET requester_id = $2 WHERE requester_id = $1`, [userId, placeholder]);
    const reviewsReviewer   = await client.query(`UPDATE reviews SET reviewer_id = $2 WHERE reviewer_id = $1`, [userId, placeholder]);
    const history           = await client.query(`UPDATE history SET author_id = $2 WHERE author_id = $1`, [userId, placeholder]);
    const notifications     = await client.query(`DELETE FROM notifications WHERE user_id = $1`, [userId]);
    const sessionViews      = await client.query(`DELETE FROM session_views WHERE user_id = $1`, [userId]);
    const sessionMembers    = await client.query(`DELETE FROM session_members WHERE user_id = $1`, [userId]);

    await client.query('COMMIT');

    const result: AnonymizeResult = {
      sessions:                sessions.rowCount ?? 0,
      comments:                comments.rowCount ?? 0,
      comments_resolved:       commentsResolved.rowCount ?? 0,
      reviews_requester:       reviewsRequester.rowCount ?? 0,
      reviews_reviewer:        reviewsReviewer.rowCount ?? 0,
      history:                 history.rowCount ?? 0,
      notifications_deleted:   notifications.rowCount ?? 0,
      session_views_deleted:   sessionViews.rowCount ?? 0,
      session_members_deleted: sessionMembers.rowCount ?? 0,
    };
    logger.info({ userId, result }, '[M21] DSGVO-Anonymisierung abgeschlossen');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error({ err, userId }, '[M21] Anonymisierung fehlgeschlagen — Rollback');
    throw err;
  } finally {
    client.release();
  }
}
