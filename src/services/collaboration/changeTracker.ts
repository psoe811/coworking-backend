// WP1 — Change/Conflict-Awareness (Schicht 2): beobachtet Yjs-Updates und erzeugt
// Awareness-Events. ADVISORY — ändert den Merge nie. Konzept: documents/Change-und-Conflict-Awareness_Konzept.md
//
// onUpdate() GIBT die Events ZURÜCK (kein Import von controller → kein Zirkelimport);
// der Aufrufer (controller) broadcastet sie. Die reine Logik (evaluateDeletion) ist isoliert testbar.
import type * as Y from 'yjs';
import { ChangeRecord, AwarenessEvent, AWARENESS_EVENT } from './awareness.types';

const FRESH_MS = Number(process.env.AWARENESS_FRESH_MS ?? 45_000);
const FEED_THROTTLE_MS = Number(process.env.AWARENESS_FEED_MS ?? 2_000);

// sessionId → (Yjs-ClientID → letzter Schreib-Zeitpunkt in ms). „frisch" = innerhalb FRESH_MS.
const recentWrites = new Map<string, Map<number, number>>();
// sessionId → letzter Feed-Zeitpunkt (Drosselung).
const lastFeed = new Map<string, number>();

export interface DeletedAuthor {
  clientId: number;
  length: number;
}

// ── Reiner Kern (Regel B): Ist eine Löschung eine semantische Kollision? ──────
// Kollision = jemand löscht *frischen* Inhalt eines *anderen* Clients.
// „aktiv" wird über „frisch" approximiert (wer kürzlich schrieb, gilt als aktiv) — v1.
export function evaluateDeletion(input: {
  sessionId: string;
  deleterClientId: number | null;
  deletedAuthors: DeletedAuthor[];
  now: number;
  recent: Map<number, number>;
  freshMs?: number;
}): Extract<AwarenessEvent, { type: 'semantic_conflict' }>['payload'] | null {
  const fresh = input.freshMs ?? FRESH_MS;
  for (const author of input.deletedAuthors) {
    if (input.deleterClientId !== null && author.clientId === input.deleterClientId) continue; // eigene Löschung
    const last = input.recent.get(author.clientId);
    if (last === undefined || input.now - last > fresh) continue; // nicht frisch ⇒ nicht aktiv
    return {
      sessionId: input.sessionId,
      who: { userId: input.deleterClientId !== null ? String(input.deleterClientId) : 'unbekannt' },
      what: 'delete',
      where: { index: 0, length: author.length },
      when: new Date(input.now).toISOString(),
      severity: 'warning',
      victim: { userId: String(author.clientId) },
    };
  }
  return null;
}

// ── Yjs-Hilfen ────────────────────────────────────────────────────────────────
// Autoren des in dieser Transaktion gelöschten Inhalts (aus deleteSet).
export function deletedAuthorsFromTransaction(tr: Y.Transaction): DeletedAuthor[] {
  const out: DeletedAuthor[] = [];
  tr.deleteSet.clients.forEach((ranges, client) => {
    const length = ranges.reduce((sum, r) => sum + r.len, 0);
    if (length > 0) out.push({ clientId: client, length });
  });
  return out;
}

// Bester-Versuch: der Client, der in dieser Transaktion am meisten fortschritt = der Auslöser (v1-Heuristik).
function deleterFromTransaction(tr: Y.Transaction): number | null {
  let deleter: number | null = null;
  let maxAdvance = 0;
  tr.afterState.forEach((clock, client) => {
    const advance = clock - (tr.beforeState.get(client) ?? 0);
    if (advance > maxAdvance) {
      maxAdvance = advance;
      deleter = client;
    }
  });
  return deleter;
}

// ── Live-Adapter: am Server-Y.Doc-Update aufrufen. Gibt zu broadcastende Events zurück; wirft nie. ──
export function onUpdate(sessionId: string, tr: Y.Transaction, now: number = Date.now()): AwarenessEvent[] {
  const events: AwarenessEvent[] = [];
  try {
    let recent = recentWrites.get(sessionId);
    if (!recent) {
      recent = new Map();
      recentWrites.set(sessionId, recent);
    }
    // Schreibende Clients als „frisch" markieren.
    tr.afterState.forEach((clock, client) => {
      if (clock > (tr.beforeState.get(client) ?? 0)) recent!.set(client, now);
    });

    const deleter = deleterFromTransaction(tr);
    const deletedAuthors = deletedAuthorsFromTransaction(tr);

    // Aktives Flag: semantische Kollision.
    if (deletedAuthors.length > 0) {
      const conflict = evaluateDeletion({ sessionId, deleterClientId: deleter, deletedAuthors, now, recent });
      if (conflict) events.push({ type: AWARENESS_EVENT.conflict, payload: conflict });
    }

    // Passiver Feed (gedrosselt).
    if (now - (lastFeed.get(sessionId) ?? 0) >= FEED_THROTTLE_MS) {
      lastFeed.set(sessionId, now);
      const record: ChangeRecord = {
        sessionId,
        who: { userId: deleter !== null ? String(deleter) : 'unbekannt' },
        what: deletedAuthors.length > 0 ? 'delete' : 'insert',
        where: { index: 0, length: deletedAuthors.reduce((s, a) => s + a.length, 0) },
        when: new Date(now).toISOString(),
      };
      events.push({ type: AWARENESS_EVENT.change, payload: record });
    }
  } catch {
    // Awareness darf den Sync niemals stören.
  }
  return events;
}

// Test-Helfer: internen Zustand zurücksetzen.
export function _resetTracker(): void {
  recentWrites.clear();
  lastFeed.clear();
}
