// D1-Vertrag — zeigt den Nutzen strukturierter Y-Typen (gegenüber reinem Text):
// konfliktfreie, feingranulare Nebenläufigkeit + strukturierte Abfrage + einfache Erweiterbarkeit.
import * as Y from 'yjs';
import { upsertNode, addEdge, toPlainModel, ModelNode } from '../services/collaboration/model.types';

describe('D1 — Modell-Vertrag (strukturierte Y-Typen)', () => {
  it('zwei Nutzer ändern gleichzeitig verschiedene Knoten/Felder → konfliktfrei zusammengeführt', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    upsertNode(a, { id: 't1', type: 'table', label: 'users', x: 0, y: 0 });
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); // b kennt t1

    // gleichzeitig: A verschiebt t1, B legt t2 an
    upsertNode(a, { id: 't1', type: 'table', label: 'users', x: 100, y: 0 });
    upsertNode(b, { id: 't2', type: 'table', label: 'orders', x: 50, y: 50 });

    // in beide Richtungen syncen
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));

    const ma = toPlainModel(a);
    expect(ma).toEqual(toPlainModel(b));                          // konvergiert (kein manuelles Merge)
    expect(ma.nodes.find((n) => n.id === 't1')!.x).toBe(100);    // A's Verschiebung erhalten
    expect(ma.nodes.map((n) => n.id).sort()).toEqual(['t1', 't2']); // B's neuer Knoten erhalten
  });

  it('strukturierte Abfrage + Kanten ohne Text-Parsing', () => {
    const d = new Y.Doc();
    upsertNode(d, { id: 't1', type: 'table', label: 'users', x: 0, y: 0 });
    upsertNode(d, { id: 't2', type: 'table', label: 'orders', x: 10, y: 0 });
    addEdge(d, { id: 'e1', from: 't1', to: 't2', label: 'fk' });
    const m = toPlainModel(d);
    expect(m.nodes).toHaveLength(2);
    expect(m.edges[0]).toMatchObject({ from: 't1', to: 't2', label: 'fk' });
  });

  it('neues Feld = nur das Interface erweitern (Helfer bleiben unverändert)', () => {
    const d = new Y.Doc();
    // FE-Sicht: ModelNode wurde z. B. um `color` ergänzt — Helfer müssen NICHT angepasst werden.
    const node: ModelNode & { color: string } = { id: 'n1', type: 'note', label: 'x', x: 0, y: 0, color: '#e11' };
    upsertNode(d, node);
    const read = toPlainModel(d).nodes[0] as ModelNode & { color?: string };
    expect(read.color).toBe('#e11');
  });
});
