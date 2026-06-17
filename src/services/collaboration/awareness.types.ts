// WP0 — Verträge für Change- & Conflict-Awareness (Schicht 2) + Telepointer.
// Diese Typen sind die gemeinsame Schnittstelle zwischen Backend-Erkennung und Frontend (Schicht 3).
// Konzept: documents/Change-und-Conflict-Awareness_Konzept.md

// ── Die 6 Fragen der Change Awareness (Tam & Greenberg 2006) ──────────────────
export interface ChangeRecord {
  sessionId: string;
  /** who — wer die Änderung ausgelöst hat */
  who: { userId: string; name?: string };
  /** what — Art der Änderung */
  what: 'insert' | 'delete' | 'format';
  /** where — Bereich im Dokument (Y.Text-Index + Länge) */
  where: { index: number; length: number };
  /** when — ISO-Zeitstempel */
  when: string;
  /** how — Diff von → nach (optional; bei delete = entfernter Text) */
  how?: { before?: string; after?: string };
  /** why — verknüpfte Begründung; NUR menschlich (Kommentar/Review), sonst undefined */
  why?: { kind: 'comment' | 'review'; refId: string };
}

// ── WS-Event: passiver Feed (jede aggregierte Änderung — „seit du weg warst") ─
export interface ChangeAwarenessEvent {
  type: 'change_awareness';
  payload: ChangeRecord;
}

// ── WS-Event: aktives Flag (erkannte semantische Kollision, Edit-vs-Delete) ────
export interface SemanticConflictEvent {
  type: 'semantic_conflict';
  payload: ChangeRecord & {
    severity: 'info' | 'warning';
    /** victim — Autor des überschriebenen/gelöschten Inhalts (Nutzer A) */
    victim: { userId: string; name?: string };
  };
}

export type AwarenessEvent = ChangeAwarenessEvent | SemanticConflictEvent;

// ── Telepointer-Awareness-State (y-protocols/awareness) ───────────────────────
// Form, die jeder Client lokal setzt und die anderen rendern.
export interface AwarenessState {
  user: { id: string; name: string; color: string };
  /** Cursor/Selektion als Y.RelativePosition (serialisiert), damit sie Edits übersteht */
  cursor?: { anchor: number; head: number };
}

// ── Event-Typ-Konstanten (eine Quelle der Wahrheit) ───────────────────────────
export const AWARENESS_EVENT = {
  change: 'change_awareness',
  conflict: 'semantic_conflict',
} as const;
