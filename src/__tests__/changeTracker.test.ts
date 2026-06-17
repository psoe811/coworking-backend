// WP1 — Change/Conflict-Awareness. Reiner Kern (evaluateDeletion) ohne Yjs;
// Adapter (onUpdate) mit echtem Y.Doc. Kein DB/Redis nötig.
import * as Y from 'yjs';
import { evaluateDeletion, onUpdate, _resetTracker } from '../services/collaboration/changeTracker';

describe('WP1 — evaluateDeletion (Regel B, reiner Kern)', () => {
  const base = (over: Partial<Parameters<typeof evaluateDeletion>[0]> = {}) => ({
    sessionId: 's1',
    deleterClientId: 2,
    deletedAuthors: [{ clientId: 1, length: 10 }],
    now: 100_000,
    recent: new Map<number, number>([[1, 99_000]]), // Autor 1 schrieb vor 1s
    freshMs: 45_000,
    ...over,
  });

  it('flaggt: B löscht frischen Inhalt von A (A aktiv)', () => {
    const r = evaluateDeletion(base());
    expect(r).not.toBeNull();
    expect(r!.victim.userId).toBe('1');
    expect(r!.who.userId).toBe('2');
    expect(r!.what).toBe('delete');
    expect(r!.severity).toBe('warning');
  });

  it('kein Flag bei eigener Löschung (Löscher == Autor)', () => {
    expect(evaluateDeletion(base({ deleterClientId: 1 }))).toBeNull();
  });

  it('kein Flag wenn Inhalt nicht frisch ist (alter Schreibzeitpunkt)', () => {
    expect(evaluateDeletion(base({ recent: new Map([[1, 100_000 - 60_000]]) }))).toBeNull();
  });

  it('kein Flag wenn Autor unbekannt/inaktiv (keine recent-Marke)', () => {
    expect(evaluateDeletion(base({ recent: new Map() }))).toBeNull();
  });

  it('kein Flag ohne gelöschte Autoren', () => {
    expect(evaluateDeletion(base({ deletedAuthors: [] }))).toBeNull();
  });
});

describe('WP1 — onUpdate (Yjs-Adapter)', () => {
  beforeEach(() => _resetTracker());

  it('liefert einen change_awareness-Feed bei einer Einfügung', () => {
    const doc = new Y.Doc();
    let events: ReturnType<typeof onUpdate> = [];
    doc.on('update', (_u, _o, _d, tr) => { events = onUpdate('s1', tr); });
    doc.getText('content').insert(0, 'hallo');
    expect(events.some((e) => e.type === 'change_awareness')).toBe(true);
    expect(events.some((e) => e.type === 'semantic_conflict')).toBe(false);
  });

  it('flaggt semantic_conflict, wenn Client B frischen Inhalt von Client A löscht', () => {
    // Zwei „Clients" als getrennte Docs, manuell synchronisiert.
    const a = new Y.Doc();
    const b = new Y.Doc();
    const sync = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from));

    // A schreibt → an B syncen, und A's Update im Tracker als „frisch" registrieren.
    a.on('update', (_u, _o, _d, tr) => onUpdate('s1', tr, 1_000));
    a.getText('content').insert(0, 'wichtiger Absatz');
    sync(a, b);

    // B löscht A's Inhalt → das Lösch-Update auf B erzeugt die Kollision.
    let events: ReturnType<typeof onUpdate> = [];
    b.on('update', (_u, _o, _d, tr) => { events = onUpdate('s1', tr, 2_000); });
    b.getText('content').delete(0, 5);

    const conflict = events.find((e) => e.type === 'semantic_conflict');
    expect(conflict).toBeDefined();
    expect(conflict!.payload.what).toBe('delete');
  });
});
