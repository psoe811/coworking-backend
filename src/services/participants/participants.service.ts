// Punkt 2 — Persistente Autorschaft.
// Hält die Brücke Yjs-ClientID → echter Nutzer dauerhaft (aus den Awareness-States) und
// leitet daraus "wer schrieb welche Stelle" (Autoren-Bereiche) ab.
// Importiert nur db/yjs → kein Controller-Import (kein Zirkelimport).
import * as Y from 'yjs';
import { docs as yjsDocs } from 'y-websocket/bin/utils';
import { db } from '../../config/db';
import { logger } from '../../config/logger';

export interface Participant {
  client_id: number;
  user_id: string;
  name: string | null;
  color: string | null;
  last_seen_at: string;
}
export interface AuthorRange { from: number; to: number; userId: string; name?: string; color?: string }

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

/** Mapping-Variante (schlank): alle ClientID→Nutzer-Bindungen einer Session. */
export async function getParticipants(sessionId: string): Promise<Participant[]> {
  const { rows } = await db.query(
    `SELECT client_id, user_id, name, color, last_seen_at
     FROM session_participants WHERE session_id = $1 ORDER BY last_seen_at DESC`,
    [sessionId],
  );
  return rows.map((r: Participant & { client_id: string | number }) => ({ ...r, client_id: Number(r.client_id) }));
}

// C2 — abfragbare Positions-Awareness: aktueller Cursor/Selektion je Nutzer aus dem Live-Doc.
export interface PresenceEntry { userId: string; name?: string; color?: string; cursor?: { anchor: number; head: number } }
export function getPresence(sessionId: string): PresenceEntry[] {
  const live = yjsDocs.get(sessionId);
  const aw = (live as unknown as { awareness?: { getStates?: () => Map<number, unknown> } } | undefined)?.awareness;
  const states = aw?.getStates?.();
  if (!states) return [];
  const out: PresenceEntry[] = [];
  states.forEach((st) => {
    const s = st as { user?: { id?: string; name?: string; color?: string }; cursor?: { anchor: number; head: number } };
    if (s?.user?.id) out.push({ userId: String(s.user.id), name: s.user.name, color: s.user.color, cursor: s.cursor });
  });
  return out;
}

// Minimaler Ausschnitt der internen Yjs-Item-Struktur (für die Autorschafts-Traversierung).
interface YItem { deleted: boolean; length: number; id: { client: number }; right: YItem | null }
type ClientUserMap = Map<number, { userId: string; name?: string; color?: string }>;

// Kern-Traversierung über die interne Item-Liste eines Y.Text (jedes Item trägt die Autor-ClientID).
function deriveAuthorshipFromText(ytext: Y.Text, clientMap: ClientUserMap): AuthorRange[] {
  const ranges: AuthorRange[] = [];
  let pos = 0;
  let item = (ytext as unknown as { _start: YItem | null })._start;
  while (item) {
    if (!item.deleted) {
      const len = item.length;
      const u = clientMap.get(item.id.client);
      const userId = u?.userId ?? String(item.id.client);
      const last = ranges[ranges.length - 1];
      if (last && last.userId === userId) {
        last.to = pos + len; // benachbarte gleiche Autoren zusammenfassen
      } else {
        ranges.push({ from: pos, to: pos + len, userId, name: u?.name, color: u?.color });
      }
      pos += len;
    }
    item = item.right;
  }
  return ranges;
}

/**
 * Rein: aus einem Yjs-Snapshot + ClientID→Nutzer-Map die Autoren-Bereiche ableiten.
 * (Für Tests und als Fallback, wenn kein Live-Doc geladen ist.)
 */
export function deriveAuthorship(snapshot: Buffer | Uint8Array, clientMap: ClientUserMap): AuthorRange[] {
  const ydoc = new Y.Doc();
  try {
    Y.applyUpdate(ydoc, snapshot instanceof Uint8Array ? snapshot : new Uint8Array(snapshot));
    return deriveAuthorshipFromText(ydoc.getText('content'), clientMap);
  } finally {
    ydoc.destroy();
  }
}

/** Autoren-Bereiche des aktuellen Dokumentstands. A4: bevorzugt das LIVE-Y.Doc (aktueller als der
 *  ~5s-Debounce-Snapshot); nur wenn kein Doc im Speicher ist, wird der persistierte Snapshot dekodiert. */
export async function getAuthorship(sessionId: string): Promise<AuthorRange[]> {
  const parts = await getParticipants(sessionId);
  const map: ClientUserMap = new Map(
    parts.map((p) => [p.client_id, { userId: p.user_id, name: p.name ?? undefined, color: p.color ?? undefined }]),
  );
  const live = yjsDocs.get(sessionId);
  if (live) return deriveAuthorshipFromText(live.getText('content'), map);

  const doc = await db.query('SELECT content_snapshot FROM documents WHERE session_id = $1', [sessionId]);
  const snapshot = doc.rows[0]?.content_snapshot as Buffer | null | undefined;
  return snapshot ? deriveAuthorship(snapshot, map) : [];
}

/** Test-Helfer: In-Memory-Drosselung zurücksetzen. */
export function _resetParticipants(): void {
  recorded.clear();
}
