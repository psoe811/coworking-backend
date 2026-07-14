# API- und Nutzungshandbuch — Co-Working-Backend

Dieses Dokument zeigt, **wie man den Dienst startet, anbindet und benutzt** (Teil A), und listet **alle Endpunkte und Events** vollständig auf (Teil B). Zielgruppe sind Integratoren: ein eigener Client (SQL-Editor, Modellierungstool) oder die Plattform aus Projekt 1. Der Dienst liefert Vertrag und Vorgehen; die Oberfläche baut der anbindende Client selbst.

Die maschinengeprüften Typen stehen in [`../contracts/be-contract.ts`](../contracts/be-contract.ts) (ins Frontend kopieren oder als Paket teilen). Die Projekt- und Ordnerstruktur beschreibt [`Projektstruktur.md`](Projektstruktur.md).

---

# Teil A — Nutzungshandbuch

## 1. Was der Dienst leistet

Ein Backend, das aus einem Einzelnutzer-Werkzeug ein Co-Working-Werkzeug macht. Möglich ist:

- **Echtzeit-Bearbeitung** desselben Dokuments durch mehrere Nutzer, konfliktfrei über Yjs-CRDT (SQL-Text und/oder Diagramm-Modell).
- **Rollen und Zugriff** je Session: owner, member, commentator, spectator, durchgesetzt in REST **und** im WebSocket-Schreibpfad.
- **Awareness:** fremde Cursor (Telepointer), Autoren-Zuordnung sowie ein Change-Feed und eine semantische Konflikterkennung (Schicht 2) über den 6 Fragen wer/was/wo/wann/wie/warum.
- **Versionsverlauf** mit benannten Ständen (geteilt und privat), Diff und Wiederherstellung.
- **Privates Arbeitsmodell:** abgekoppelt entwerfen und bewusst ins geteilte Dokument veröffentlichen.
- **Kommentare** mit Threads, Auflösen und @-Erwähnungen.
- **Peer-Review** an einem eingefrorenen Stand, mit mehreren Reviewern und gezielter Adressierung.
- **Koordination:** Aufgaben, synchroner Chat, dauerhafte Benachrichtigungen (auch für abwesende Nutzer).
- **Datenhoheit:** Export einer Session bzw. der eigenen Daten (DSGVO Art. 15).

## 2. Voraussetzungen und Start

**Mit Docker (empfohlen):**

```bash
cp .env.example .env
docker-compose up
```

Der Server läuft dann auf Port `3000`; Node.js, PostgreSQL und Redis starten zusammen, die Datenbankmigrationen laufen beim Start automatisch durch.

**Ohne Docker (lokale Entwicklung):**

```bash
npm install
npm run dev          # Hot-Reload; setzt laufende PostgreSQL- und Redis-Instanz voraus
```

**Wichtigste Umgebungsvariablen** (vollständig in `.env.example` / [`../README.md`](../README.md)):

| Variable | Zweck |
|---|---|
| `PORT` | HTTP- und WebSocket-Port (Standard `3000`) |
| `DB_*` / `REDIS_*` | Verbindungsdaten für PostgreSQL und Redis |
| `CORS_ORIGIN` | erlaubte Origin des Clients |
| `AUTH_SERVICE_URL` | Token-Validierungs-Endpoint von Projekt 1 |

**Dev- vs. Produktivmodus:** Ohne gesetztes `AUTH_SERVICE_URL` läuft der Server im **Dev-Modus** (keine Token-Prüfung, alle Anfragen gelten als `dev-user`). Sobald `AUTH_SERVICE_URL` gesetzt ist, wird jeder Aufruf gegen Projekt 1 validiert (Details in [Teil B](#authentifizierung)).

## 3. Mentales Modell

Einmal verstanden, erklärt sich der Rest von selbst:

```
EINE Session = EIN geteiltes Y.Doc (identifiziert über die sessionId).
  ├─ getText('content')   → SQL-Text (M10)
  ├─ getMap('elements')   → Diagramm-Knoten (M11)
  └─ getArray('edges')    → Diagramm-Kanten (M11)

DREI Kanäle über zwei Verbindungen:
  1) WS /sync/:sessionId?token=   → Dokument live halten + fremde Cursor (Yjs + Awareness, binär)
  2) WS-Events (gleiche Verbindung) → Live-Signale als JSON (comment.*, review.*, semantic_conflict, …)
  3) REST /api/… (Bearer-Token)     → strukturierte Daten auf Abruf
```

Drei Merksätze:

1. Es wird **nie ein neues Doc angelegt** (außer bei einer neuen Session). Laden und Wiederherstellen schreiben **in das bestehende** Doc.
2. **Rollen** entscheiden, was erlaubt ist. Der Server verwirft unzulässige Schreibzugriffe ohnehin.
3. **Schicht 2 ist beratend.** Sie meldet „wer/was/wo/Konflikt", verändert das Doc aber nie selbst.

## 4. Schnellstart: verbinden

```ts
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';

const doc = new Y.Doc();
const provider = new WebsocketProvider('ws://HOST:3000/sync', sessionId, doc, {
  params: { token },   // im Produktivbetrieb Pflicht, im Dev-Modus ignoriert
});

// Rolle kommt kurz nach dem Yjs-Handshake (~50 ms, nicht als erster Frame):
//   { type: 'session.role', payload: { role, can_edit } }
// Bei can_edit === false den Editor read-only schalten.
```

REST-Aufrufe tragen denselben Token im Header:

```ts
fetch('/api/…', { headers: { Authorization: `Bearer ${token}` } });
```

## 5. Kernabläufe

Alle Codeblöcke sind framework-neutral (Yjs + `fetch`); die Typen stehen in `be-contract.ts`.

### 5.1 Session, Mitglieder und Rollen

```ts
// Anlegen (der Ersteller wird owner):
const s = await (await fetch('/api/sessions', {
  method: 'POST', headers, body: JSON.stringify({ name: 'Meine Session' }),
})).json();

// Beitritt per Einladungs-Token (owner erzeugt, Gast löst ein):
await fetch(`/api/sessions/${s.id}/invite`, { method: 'POST', headers, body: JSON.stringify({ role: 'member' }) });
await fetch(`/api/sessions/${s.id}/join`,   { method: 'POST', headers, body: JSON.stringify({ token }) });
```

`GET /api/sessions/:id` liefert zusätzlich `your_role`; die Rechte-Matrix steht in Abschnitt 6.

### 5.2 Live bearbeiten (M10 Text, M11 Modell)

Sync und Persistenz sind **geschenkt**, sobald in die Y-Typen geschrieben wird.

**M10 (Text):** ein Editor-Binding (`y-codemirror`, `y-monaco`, …) an `doc.getText('content')` hängen.

**M11 (Modell): pro Zelle feldweise schreiben**, nie das ganze Array ersetzen. Das hält parallele Änderungen konfliktfrei:

```ts
const elements = doc.getMap('elements');   // Map<nodeId, Y.Map<field, value>>
const edges    = doc.getArray('edges');

doc.transact(() => {
  let n = elements.get('t1');
  if (!n) { n = new Y.Map(); elements.set('t1', n); }
  n.set('type', 'table'); n.set('label', 'Kunde'); n.set('x', 0); n.set('y', 0);
  n.set('width', 120); n.set('height', 60);   // Größe beim Resize mitgeben, sonst synct sie nicht
  n.set('style', cell.style);                 // MaxGraph-Style mitgeben, sonst gehen Farben/Formen verloren
}, 'local');                                    // eigene Writes taggen

elements.observeDeep((_e, txn) => { if (txn.origin !== 'local') render(); }); // nur Fremdänderungen neu zeichnen
```

Zum Löschen einzelner Zellen `elements.delete(id)` verwenden, nie das ganze Array leeren.

### 5.3 Awareness (Cursor)

```ts
provider.awareness.setLocalStateField('user',   { id, name: 'Alice', color: '#e8710a' });
provider.awareness.setLocalStateField('cursor', { anchor, head });
provider.awareness.on('change', () => renderRemoteCursors(provider.awareness.getStates()));
```

### 5.4 Gespeicherte Stände

Zwei Eimer: **session** (geteilt, max. 10 manuell) und **personal** (privat je Nutzer, 5 manuell + 1 Auto-Slot). Ein Stand friert Text **und** Modell ein.

```ts
const r = await fetch(`/api/sessions/${id}/history`, {
  method: 'POST', headers,
  body: JSON.stringify({ content, name: 'vor Refactor', scope: 'personal' }),
});
if (r.status === 409) { /* Eimer voll: BucketFullError → erst einen Stand löschen */ }

// Wiederherstellen (nur owner): sichert den Live-Stand automatisch, broadcastet history.restored:
const { content: c, model_json: m } = await (await fetch(
  `/api/sessions/${id}/history/${v}/restore`, { method: 'POST', headers })).json();
doc.transact(() => { applyText(c); applyModel(m); });   // überschreibt das geteilte Doc für alle
```

### 5.5 Privates Arbeitsmodell und Veröffentlichen

Privat, **nicht gesynct**, dann bewusst beisteuern:

```ts
await fetch(`/api/sessions/${id}/draft`, { method: 'PUT', headers, body: JSON.stringify({ content, model_json }) });

const res = await (await fetch(`/api/sessions/${id}/draft/publish`, {
  method: 'POST', headers, body: JSON.stringify({ mode: 'merge' }),  // merge = additiv (Editor), replace = ersetzend (owner)
})).json();
doc.transact(() => applyModel(res.model_json));   // ins geteilte Doc einspielen (Server hat vorher gesichert)
```

Bei veralteter Basis antwortet `publish` mit `409` (erst den gemeinsamen Stand übernehmen). Event: `draft.published`.

### 5.6 Kommentare

```ts
await fetch(`/api/sessions/${id}/comments`, { method: 'POST', headers, body: JSON.stringify({
  content: '@bob hier fehlt ein JOIN', position: { line: 5, character: 12 }, parent_id: null,
}) });
// PATCH /api/comments/:id/resolve | reopen zum Auflösen; Events comment.created/updated/deleted.
// @-Erwähnung erzeugt eine mention-Benachrichtigung.
```

### 5.7 Peer-Review

Nur owner/member; gebunden an einen **gespeicherten Stand** (Text + Modell):

```ts
// 1) Stand sichern (5.4) → versionId. 2) Anfrage (gezielt oder an alle):
await fetch('/api/reviews', { method: 'POST', headers, body: JSON.stringify({
  sessionId, versionId, audience: 'selected', assignees: ['bob', 'carol'],
}) });
// 3) Reviewer öffnet und sieht den eingefrorenen Stand in EINEM Aufruf:
const rev = await (await fetch(`/api/reviews/${rid}`, { headers })).json();  // ReviewAggregate
// 4) Feedback (mehrere Reviewer, je eigenes): POST /api/reviews/:id/feedback { feedback, verdict? }
// 5) Abschließen (Anfrager/owner): POST /api/reviews/:id/close
```

Feedback ist eine **Liste** (`rev.feedback[]`), Reviewer stehen in `feedback[].author_id`. Events: `review.created`, `review.feedback_added`, `review.closed`.

### 5.8 Schicht 2: Änderungen und Konflikte

```ts
provider.ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch { return; }   // Yjs-Frames sind binär → ignorieren
  if (m.type === 'semantic_conflict') {
    const c = m.payload;                                       // ChangeRecord + severity + victim
    if (c.where.target === 'model') highlightNode(c.where.elementId);
    else                            highlightText(c.where.index, c.where.length);
  }
});
```

Beim Rendern immer **auf `where.target` verzweigen** (`'model'` → Element-IDs, sonst Text-Index). Nachlesbar auch über `GET /api/sessions/:id/changes`.

### 5.9 Aufgaben, Chat, Benachrichtigungen

- **Aufgaben:** `POST/GET /api/sessions/:id/tasks`, `PATCH/DELETE /api/tasks/:taskId`; Events `task.*`.
- **Chat:** `POST/GET /api/sessions/:id/chat`; Event `chat.message` (zusätzlich persistiert).
- **Benachrichtigungen:** `GET /api/notifications`, `…/unread-count`, `POST …/read`. Erreichen auch **abwesende** Nutzer (anders als die flüchtigen WS-Events).

### 5.10 Export und DSGVO

- `GET /api/sessions/:id/export` — kompletter Session-Inhalt (Text, Kommentare, Reviews, History); `?format=md` für Markdown.
- `GET /api/me/export` — alle Daten des anfragenden Nutzers (Auskunftsrecht Art. 15).

## 6. Rollen und Rechte

| Rolle | Editieren | Peer-Review | Kommentieren | Kommentare sehen | Text + Modell |
|---|---|---|---|---|---|
| owner / member | ✅ | ✅ | ✅ | ✅ | ✅ |
| commentator | ❌ | ❌ | ✅ | ✅ | ✅ |
| spectator | ❌ | ❌ | ❌ | ❌ | ✅ (read-only) |

Nicht-Mitglieder erhalten überall `403`; die WebSocket-Verbindung wird gar nicht erst angenommen. `403` im Client sauber behandeln (z. B. „Zugriff anfragen").

## 7. Betriebsverhalten (für Integratoren)

Der Client muss keine eigene Sync- oder Reconnect-Logik bauen; der `WebsocketProvider` übernimmt das.

| Zeitpunkt | Verhalten |
|---|---|
| Erster Connect | letzter Snapshot aus Redis (< 1 ms) oder PostgreSQL |
| Während der Session | Debounce-Snapshot nach Redis und PostgreSQL |
| Letzter Disconnect | finaler Schreibvorgang in PostgreSQL + Versionseintrag |
| Server-Neustart | Präsenz-Keys laufen per TTL ab; Dokument-Snapshots bleiben 24 h in Redis |

**Offline (M16):** Clients binden zusätzlich `y-indexeddb` ein; zeitversetzte Bearbeitungen werden beim Reconnect verlustfrei zusammengeführt.

---

# Teil B — API-Referenz

**Base URL:** `http://HOST:3000`  ·  **WebSocket:** `ws://HOST:3000`  ·  Antworten sind JSON.
Casing: DB-nahe REST-Antworten sind **snake_case**; der Live-Awareness-Vertrag (`ChangeRecord`, Präsenz) ist bewusst **camelCase**.

## Authentifizierung

Alle Endpunkte unter `/api` erwarten im Produktivbetrieb einen Bearer-Token:

```
Authorization: Bearer <token>
```

Der Token wird von Projekt 1 ausgestellt; der Server leitet ihn zur Prüfung an `AUTH_SERVICE_URL` weiter und setzt daraus die Nutzeridentität (`created_by`, `author_id` usw. kommen **immer** aus dem Token, nie aus dem Body). Ist `AUTH_SERVICE_URL` nicht gesetzt (**Dev-Modus**), entfällt die Prüfung und der Nutzer gilt als `dev-user`.

## Fehlerformat

Einheitlich, verschachtelt:

```json
{ "error": { "message": "Route nicht gefunden", "status": 404 } }
```

Fälle ohne expliziten Status fallen auf `500` zurück. `401` bei fehlendem/ungültigem Token, `403` bei fehlender Berechtigung/Mitgliedschaft, `404` bei unbekannter Ressource.

## REST-Endpunkte

### Health

| Methode | Pfad | Zweck |
|---|---|---|
| `GET` | `/health` | Serverstatus (kein Token). Antwort `{ "status": "ok" }` |

### Sessions, Mitglieder und Rollen

| Methode | Pfad | Zweck | Rolle |
|---|---|---|---|
| `POST` | `/api/sessions` | Session anlegen (Ersteller wird owner; legt leeres Doc mit an) | eingeloggt |
| `GET` | `/api/sessions[?active=true]` | eigene Sessions, je Session `active_users` | eingeloggt |
| `GET` | `/api/sessions/:id` | Session + `active_users` + `your_role` + `comments_hidden_for_reviewers` | Mitglied |
| `DELETE` | `/api/sessions/:id` | Session inkl. abhängiger Daten löschen | owner |
| `POST` | `/api/sessions/:id/members { userId, role }` | Mitglied hinzufügen (`member`/`commentator`/`spectator`) | owner |
| `DELETE` | `/api/sessions/:id/members/:userId` | Mitglied entfernen | owner |
| `POST` | `/api/sessions/:id/invite { role }` | Einladungs-Token (TTL) erzeugen | owner |
| `POST` | `/api/sessions/:id/join { token }` | per Token beitreten | eingeloggt |
| `POST` | `/api/sessions/:id/join-self` | sich selbst als `spectator` eintragen | eingeloggt |
| `PATCH` | `/api/sessions/:id/comment-visibility { hidden }` | Team-Kommentare für commentator aus-/einblenden | owner |
| `GET` | `/api/sessions/:id/participants` | `[{ client_id, user_id, name, color, last_seen_at }]` | Mitglied |
| `GET` | `/api/sessions/:id/authorship` | `[{ from, to, userId, name?, color? }]` (Blame) | Mitglied |
| `GET` | `/api/sessions/:id/presence` | `[{ userId, name?, color?, cursor? }]` | Mitglied |

**`POST /api/sessions`** — Body `{ "name": "…" }` → `201 { id, name, created_by, created_at }`.

### Versionsverlauf (gespeicherte Stände)

Zwei Eimer (`scope`): `session` (geteilt, max. 10 manuell) und `personal` (privat, 5 manuell + 1 Auto-Slot). Auto-Slots (`kind='auto'`) zählen nicht zum Limit und sind nicht manuell löschbar. Typ: `HistoryVersion`.

| Methode | Pfad | Zweck |
|---|---|---|
| `GET` | `/api/sessions/:id/history[?scope=session\|personal]` | Stände auflisten (ohne `scope`: kompletter Verlauf, `?limit≤200&offset`) |
| `POST` | `/api/sessions/:id/history` | benannten Stand speichern → `201 HistoryVersion` / `409 BucketFullError` |
| `GET` | `/api/sessions/:id/history/:version` | Stand laden (read-only): `{ content, model_json }` |
| `GET` | `/api/sessions/:id/history/diff?from=1&to=2` | zeilenweiser Text-Diff (`diff[]` mit `-`/`+`) |
| `DELETE` | `/api/history/:versionId` | Stand löschen (personal: Autor; session: Autor/owner) |
| `PATCH` | `/api/history/:versionId` | umbenennen `{ name }` **oder** Inhalt ersetzen `{ content?, model_json? }` |
| `POST` | `/api/sessions/:id/history/:version/restore` | wiederherstellen → `{ content, model_json }`, Event `history.restored` (nur owner) |

**`POST …/history`** — Body `{ content, name, scope?, model_json? }`. `model_json` gesetzt → speichert **dieses** Modell; weggelassen → Server nimmt das Modell aus dem Live-Doc. `409`-Body: `{ error, bucket, limit, used }`.

### Privates Arbeitsmodell (Entwurf)

| Methode | Pfad | Zweck |
|---|---|---|
| `GET` | `/api/sessions/:id/draft` | eigener Entwurf `{ content, model_json }` |
| `PUT` | `/api/sessions/:id/draft { content?, model_json?, base_snapshot? }` | upsert (nur der eigene) |
| `DELETE` | `/api/sessions/:id/draft` | verwerfen |
| `POST` | `/api/sessions/:id/draft/publish { mode, confirmReplace? }` | ins Live-Doc schreiben, Event `draft.published` |

`mode: 'merge'` (additiv, Editor) oder `'replace'` (ersetzend, owner). Bei veralteter Basis `409` (merge: erst gemeinsamen Stand übernehmen; replace: `StaleReplaceError`, `confirmReplace: true` erzwingt).

### Kommentare

| Methode | Pfad | Zweck |
|---|---|---|
| `POST` | `/api/sessions/:id/comments` | Kommentar anlegen → Event `comment.created` |
| `GET` | `/api/sessions/:id/comments[?resolved=false]` | Kommentare (flach, `parent_id` zum Gruppieren) |
| `PATCH` | `/api/comments/:id/resolve` · `/reopen` | auflösen/öffnen → Event `comment.updated` |
| `DELETE` | `/api/comments/:id` | eigenen Kommentar löschen (Threads via CASCADE) |

**Body** `{ content, position?, parent_id?, review_id?, node_id? }`. `parent_id` = Antwort (eine Ebene), `review_id` = an ein Review gekoppelt, `node_id` = an einen Modell-Knoten geheftet. spectator → `403`; bei aktivem Sichtbarkeits-Schalter sieht commentator ein leeres Array.

### Peer-Review

Status `offen → in_review → abgeschlossen` (abgeleitet). Nur owner/member. Gebunden an eine eingefrorene Version (`versionId` Pflicht).

| Methode | Pfad | Zweck |
|---|---|---|
| `POST` | `/api/reviews` | Anfrage `{ sessionId, versionId, audience?, assignees? }` → `201 ReviewAggregate`, Event `review.created` |
| `POST` | `/api/reviews/:id/feedback` | `{ feedback, verdict? }` (Upsert je Reviewer) → Event `review.feedback_added` |
| `POST` | `/api/reviews/:id/close` | abschließen (Anfrager/owner) → Event `review.closed` |
| `GET` | `/api/reviews/:id` | `ReviewAggregate` inkl. eingebetteter Version (Text + Modell), Feedback, Kommentaren |
| `GET` | `/api/sessions/:id/reviews` | `ReviewListItem[]` (mit `feedback[]`/`assignees`/`version_number`, ohne schweren `version.content`) |

`audience: 'all'` (jeder owner/member) oder `'selected'` (nur `assignees`; schließt automatisch, sobald alle abgegeben haben). `verdict`: `approved` / `changes_requested` / `rejected`.

### Change-Feed (Schicht 2)

| Methode | Pfad | Zweck |
|---|---|---|
| `GET` | `/api/sessions/:id/changes[?since=ISO&since_last_visit=true&limit&offset]` | nachlesbarer `ChangeRecord`-Feed (Form wie das `change_awareness`-Event) |
| `PATCH` | `/api/sessions/:id/changes/:cid/why { kind, refId }` | Änderung mit Begründung verknüpfen (`comment`/`review`) |
| `GET` | `/api/sessions/:id/since-last-visit` | grobe Zähler `{ new_comments, new_versions, new_reviews }` |

### Aufgaben

| Methode | Pfad | Zweck | Rolle |
|---|---|---|---|
| `POST` | `/api/sessions/:id/tasks { title, description?, assignee_user_id? }` | anlegen | owner/member |
| `GET` | `/api/sessions/:id/tasks` | Liste | Mitglied |
| `PATCH` | `/api/tasks/:taskId { title?, description?, assignee_user_id?, status? }` | ändern/zuweisen (`open`/`in_progress`/`done`) | owner/member |
| `DELETE` | `/api/tasks/:taskId` | löschen | Ersteller/owner |

Events: `task.created` / `task.updated` / `task.deleted`.

### Chat

| Methode | Pfad | Zweck |
|---|---|---|
| `POST` | `/api/sessions/:id/chat { content }` | senden → Event `chat.message` (+ persistiert) |
| `GET` | `/api/sessions/:id/chat?limit&offset` | Verlauf |
| `DELETE` | `/api/chat/:messageId` | löschen (Autor/owner) → Event `chat.deleted` |

### Benachrichtigungen

Dauerhaft, erreichen auch abwesende Nutzer. Jeder sieht/ändert nur eigene.

| Methode | Pfad | Zweck |
|---|---|---|
| `GET` | `/api/notifications[?unread=true]` | eigene, neueste zuerst |
| `GET` | `/api/notifications/unread-count` | `{ count }` (Badge) |
| `POST` | `/api/notifications/:id/read` · `/read-all` | als gelesen markieren |
| `POST` | `/api/sessions/:id/seen` | Session als „jetzt gesehen" markieren |
| `GET` | `/api/notifications/digest` | Digest-Vorschau `{ count, subject, lines }` |

Typen: `mention` · `comment` · `reply` · `review_requested` · `review_feedback` · `conflict`. Das `data`-Feld trägt bei `conflict`/`load` `{ actor, detail }` für sprechende Texte.

### Export und Datenhoheit

| Methode | Pfad | Zweck |
|---|---|---|
| `GET` | `/api/sessions/:id/export[?format=md]` | Session-Inhalt (Text, Kommentare, Reviews, History); `md` = Markdown |
| `GET` | `/api/me/export` | alle Daten des Nutzers (DSGVO Art. 15) |

## WebSocket-Protokoll

### Verbindung

```
ws://HOST:3000/sync/<sessionId>?token=<JWT>
```

Voraussetzungen: `sessionId` im UUID-Format, Session existiert, im Produktivbetrieb gültiger `token`. Andernfalls wird die Verbindung sofort getrennt.

### Yjs-Synchronisation und Modell-Typen

Standard-`y-websocket`-Protokoll; Client bindet über `WebsocketProvider` (siehe Teil A §4). Im geteilten `Y.Doc`:

- `getText('content')` — SQL-Text (M10).
- `getMap('elements')` — Knoten (M11); jeder Knoten eine `Y.Map` mit `id/type/label/x/y` und optional `width/height/style`.
- `getArray('edges')` — Kanten (M11).

Feldweise schreiben (nicht ganze Knoten/Arrays ersetzen); `style` (MaxGraph) und `width/height` beim Schreiben mitgeben. Schema: `ModelNode`/`ModelEdge` in `be-contract.ts`.

### Awareness (Telepointer)

Über das eingebaute Yjs-Awareness-Protokoll (kein eigenes JSON-Event):

```ts
interface AwarenessState {
  user: { id: string; name: string; color: string };
  cursor?: { anchor: number; head: number };   // Y.RelativePosition, serialisiert
}
```

### JSON-Events (Kanal 2)

Über dieselbe Verbindung; Clients prüfen, ob eine Nachricht JSON ist (Yjs-Frames sind binär). Vertrag: `WSEvent` in `be-contract.ts`.

| Event | Auslöser | Payload |
|---|---|---|
| `session.role` | ~50 ms nach dem Yjs-Handshake | `{ role, can_edit, active_version_id? }` |
| `comment.created` / `.updated` / `.deleted` | Kommentar-Routen | `Comment` bzw. `{ id }` |
| `review.created` / `.feedback_added` / `.closed` | Review-Routen | `ReviewAggregate` |
| `change_awareness` | serverseitige Change-Erkennung (debounced) | `ChangeRecord` |
| `semantic_conflict` | Kollisions-Erkennung (Edit-vs-Delete) | `ChangeRecord` + `severity` + `victim` |
| `task.created` / `.updated` / `.deleted` | Task-Routen | `SessionTask` bzw. `{ id }` |
| `chat.message` / `chat.deleted` | Chat-Routen | Chat-Objekt bzw. `{ id }` |
| `history.restored` / `.created` / `.updated` / `.active_version` | History-Routen | siehe `WSEvent` |
| `draft.published` | Draft-Publish | `{ by, mode }` |

Die Live-Events erreichen nur **gerade Verbundene**. Dauerhafte Gegenstücke für Abwesende: Benachrichtigungen, Chat-Verlauf und der Change-Feed.

### ChangeRecord (Schicht-2-Vertrag)

Beide Awareness-Events tragen einen `ChangeRecord` nach den 6 Awareness-Fragen (Tam & Greenberg):

```ts
interface ChangeRecord {
  sessionId: string;
  who:  { userId: string; name?: string };                 // wer
  what: 'insert'|'delete'|'format'                          // Text
      | 'node.added'|'node.moved'|'node.deleted'            // Modell-Knoten
      | 'edge.created'|'edge.deleted' | 'field.changed';    // Modell-Kanten/Feld
  where: { target?: 'text'|'model'; index?: number; length?: number;
           elementId?: string; edgeId?: string; field?: string };
  when: string;                                             // ISO
  how?: { before?: unknown; after?: unknown };
  why?: { kind: 'comment'|'review'; refId: string };
}
// semantic_conflict zusätzlich: severity: 'info'|'warning'; victim: { userId; name? }
```

Beim Rendern auf `where.target` verzweigen (`'model'` → IDs, sonst Text-Index).

## Persistenz-Verhalten

| Zeitpunkt | Verhalten |
|---|---|
| Erster Connect | letzter Snapshot aus Redis (< 1 ms) oder PostgreSQL |
| Während der Session (debounced) | Snapshot nach Redis + PostgreSQL |
| Letzter Disconnect | finaler UPSERT in PostgreSQL + Versionseintrag in `history` |
| Server-Neustart | Präsenz-Keys laufen per TTL ab; Dokument-Snapshots bleiben 24 h in Redis |

## Typen-Vertrag

Alle Request-/Response-/Event-Typen liegen selbst-enthalten (keine Imports) in [`../contracts/be-contract.ts`](../contracts/be-contract.ts) und lassen sich direkt ins Frontend kopieren oder als Paket teilen.
