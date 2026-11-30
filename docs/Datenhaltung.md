# Datenhaltung — Projekt 5: Co-Working-Umgebung

**Stand:** 29.06.2026 · **Branch:** `main`
**Betrifft:** M1–M23 + N1 + Schicht-2-Awareness + Cleanup + **T-BE-Updates** (Rollen-Umbenennung, History-Eimer/Modell, Peer-Review-Umbau, privates Arbeitsmodell)
**Schema-Referenz:** [`db/schema.sql`](../db/schema.sql) · **Typen für FE:** [`contracts/be-contract.ts`](../contracts/be-contract.ts)
**Hinweis:** Die endgültige, validierte Schema-Referenz (alle Tabellen + Indizes, FK-korrekt) liegt in [`db/schema.sql`](../db/schema.sql) — sie wurde gegen das migrierte Schema per `pg_dump` byte-genau abgeglichen. Dieses Dokument erklärt die Tabellen **fachlich**.

> **Aktualisierung (Juli 2026):** Alle Migrationen wurden inzwischen in **eine** [`db/migrations/001_init.sql`](../db/migrations/001_init.sql) **konsolidiert**. Die Migrations-Nummern unten (z. B. „020"/„024") sind daher nur noch **historische Herkunftshinweise**, keine echten Dateien mehr. Dabei entfiel die Tabelle **`session_participants`** (§2.7). Später hinzugekommen: **`notifications.data`** (JSONB — Lade-/Publish-Benachrichtigung, §2.10), **`comments.node_id`** (Knoten-Kommentare M11) und **`session_drafts.base_snapshot`** (JSONB). Autoritativer Ist-Stand: `db/migrations/001_init.sql` bzw. `db/schema.sql`.

---

## Inhaltsverzeichnis

1. [Übersicht: Drei Speicherorte](#1-übersicht-drei-speicherorte)
2. [PostgreSQL — persistente Datenhaltung](#2-postgresql--persistente-datenhaltung) (12 Tabellen)
3. [Redis — flüchtiger Schnellspeicher](#3-redis--flüchtiger-schnellspeicher)
4. [Das Yjs-Binärformat (BYTEA)](#4-das-yjs-binärformat-bytea)
5. [Persistenz-Strategie im Betrieb](#5-persistenz-strategie-im-betrieb)
6. [Transaktionen und Advisory Locks](#6-transaktionen-und-advisory-locks)
7. [Migrations-System](#7-migrations-system)
8. [Präsenz & flüchtige Zustände](#8-präsenz--flüchtige-zustände)
9. [Datenlöschung, Kaskadierung & DSGVO](#9-datenlöschung-kaskadierung--dsgvo)
10. [Zusammenfassung: Was wird wo gespeichert](#10-zusammenfassung-was-wird-wo-gespeichert)

---

## 1. Übersicht: Drei Speicherorte

| Speicher | Rolle | Überlebt Restart | Inhalt |
|---|---|---|---|
| **PostgreSQL** | dauerhafte Fachdaten | **ja** (Disk) | **12 Tabellen**, relationale Struktur, UUID-PKs |
| **Redis** | heißer Zustand / Cache | nein (TTL) | Snapshot-Cache, **Präsenz-Keys**, Pub/Sub, Einladungs-Token |
| **Yjs-CRDT** | lebendes Dokument | nein (RAM) | Y.Text/Y.Map je *aktiver* Session, im Server-Arbeitsspeicher |

**Grundprinzip:** PostgreSQL sichert alles Dauerhafte ab; Redis beschleunigt (Reconnect-Snapshots, Live-Präsenz, instanzübergreifende Broadcasts); das Yjs-Dokument lebt nur im RAM, solange Clients verbunden sind, und wird als Binär-Snapshot nach Redis+PostgreSQL gesichert.

---

## 2. PostgreSQL — persistente Datenhaltung

Verbindung: `src/config/db.ts` — ein `pg.Pool`, den alle Services teilen.

```typescript
import { db } from '../../config/db';
const result = await db.query('SELECT ...', [params]);
```

**Konventionen (durchgängig):** UUID-Primärschlüssel via `gen_random_uuid()` (Extension `pgcrypto`), Zeitstempel als `TIMESTAMPTZ DEFAULT NOW()`, Spaltennamen **snake_case**, alle session-bezogenen Tabellen mit `ON DELETE CASCADE`. Nutzer-IDs sind **externe** `VARCHAR(255)` (aus dem Auth-Service M12), **kein** FK auf eine `users`-Tabelle (es gibt keine).

### 2.1 sessions — der Kollaborations-Raum
```sql
CREATE TABLE sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(255) NOT NULL,
  created_by  VARCHAR(255) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  comments_hidden_for_reviewers BOOLEAN NOT NULL DEFAULT false   -- Migration 020
);
```
Wurzel-Entität; die `id` ist zugleich der Yjs-`docName` (`/sync/<id>`). `comments_hidden_for_reviewers` ist der **globale Schalter**, mit dem das Team bei der Abgabe interne Kommentare vor `commentator` verbirgt (Spaltenname historisch; `spectator` sieht ohnehin keine Kommentare). Eine Session wird zusammen mit einem `documents`-Row **und** einem `session_members`-Owner-Eintrag in *einer* Transaktion angelegt.

### 2.2 documents — Yjs-Snapshot (1:1 zur Session)
```sql
CREATE TABLE documents (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  content_snapshot BYTEA,
  version          INTEGER NOT NULL DEFAULT 0,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT documents_session_id_unique UNIQUE (session_id)     -- Migration 004
);
```
`content_snapshot` = Yjs-Dokumentzustand als Binär-Buffer (`Y.encodeStateAsUpdate(ydoc)`, siehe §4). Der `UNIQUE`-Constraint erzwingt 1 Session = 1 Dokument und ermöglicht `ON CONFLICT (session_id) DO UPDATE` (kein stiller Datenverlust). Strukturierte Modelldaten (`Y.Map('elements')`, M11) lägen **im selben** Snapshot — kein eigenes Feld nötig.

### 2.3 history — Versionsverlauf (M7)
```sql
CREATE TABLE history (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  author_id      VARCHAR(255) NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version_number INTEGER NOT NULL DEFAULT 0,   -- Migration 003
  content        TEXT    NOT NULL DEFAULT '',  -- Migration 003
  name           TEXT,                         -- 022: benannter Stand (NULL bei Auto-Slots)
  scope          VARCHAR(16) NOT NULL DEFAULT 'session',  -- 022: 'session' | 'personal'
  kind           VARCHAR(16) NOT NULL DEFAULT 'manual',   -- 022: 'manual' | 'auto'
  model_json     JSONB,                        -- 024: {nodes,edges} (M11) oder NULL = reine Textversion
  CONSTRAINT history_scope_chk CHECK (scope IN ('session','personal')),
  CONSTRAINT history_kind_chk  CHECK (kind  IN ('manual','auto'))
);
```
Unveränderliche Versions-Snapshots — seit **T-BE-Updates** mit **zwei Eimern** (`scope`: `session` geteilt / `personal` privat), **Namen**, **Auto-Slots** (`kind='auto'`: „letzter Session-Stand" + „mein letzter Stand" je Nutzer) und **Modell** (`model_json` → ein Stand trägt Text **und** Diagramm). `version_number` aufsteigend je Session (Advisory Lock, §6). Limits (nur manuelle): Session 10, persönlich 5 — bei voll `409` (kein stilles Prune). Die `snapshot`-Spalte (001) wurde in **006** entfernt, die ungenutzte `diff`-Spalte in **028**; der Diff (nur Text) wird on-the-fly berechnet (`/history/diff`).

### 2.4 comments — Kommentare, Threads, Review-Bezug (M8/M18/M23)
```sql
CREATE TABLE comments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  author_id   VARCHAR(255) NOT NULL,
  content     TEXT NOT NULL,
  position    JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  parent_id   UUID REFERENCES comments(id) ON DELETE CASCADE,    -- Migration 010 (Antworten, 1 Ebene)
  resolved_at TIMESTAMPTZ,                                       -- Migration 010
  resolved_by VARCHAR(255),                                      -- Migration 010
  review_id   UUID REFERENCES reviews(id) ON DELETE SET NULL     -- Migration 013
);
```
`position` (JSONB) verankert den Kommentar im Dokument (`{ line, character }`). `parent_id` bildet Threads (genau eine Ebene, vom Code erzwungen); `resolved_at/by` markiert „erledigt"; `review_id` hängt einen Kommentar an ein Review (M23).

### 2.5 reviews — Peer-Review-Workflow *(T-BE-Updates: Multi-Reviewer)*
```sql
CREATE TABLE reviews (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  status       VARCHAR(50) NOT NULL DEFAULT 'offen'
               CHECK (status IN ('offen', 'in_review', 'abgeschlossen')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  requester_id VARCHAR(255) NOT NULL,                            -- 002 add → 007 NOT NULL
  version_id   UUID REFERENCES history(id) ON DELETE SET NULL,   -- Migration 008
  audience     VARCHAR(10) NOT NULL DEFAULT 'all'                -- 027: 'all' | 'selected'
               CHECK (audience IN ('all','selected'))
  -- 027 ENTFERNT: reviewer_id + feedback (→ review_feedback, Multi-Reviewer)
);

-- 027: gezielt angefragte Reviewer (nur bei audience='selected')
CREATE TABLE review_assignees (
  review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  user_id   VARCHAR(255) NOT NULL,
  PRIMARY KEY (review_id, user_id)
);

-- 027: je Reviewer ein eigenes Feedback (+ optionales Verdikt)
CREATE TABLE review_feedback (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id  UUID NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  author_id  VARCHAR(255) NOT NULL,
  feedback   TEXT NOT NULL,
  verdict    VARCHAR(20) CHECK (verdict IS NULL OR verdict IN ('approved','changes_requested','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (review_id, author_id)
);
```
Workflow `offen → in_review → abgeschlossen` (**abgeleitet**). `requester_id` = Anfragender; `version_id` bindet das Review an einen **gespeicherten Stand** (Pflicht im API-Vertrag). **Mehrere Reviewer** geben je eigenes Feedback in `review_feedback` (Reviewer = `author_id`); `reviewer_id`/`feedback`/`claim` gibt es nicht mehr. `audience` + `review_assignees` steuern „an alle" vs. „gezielt".

### 2.6 session_members — Mitgliedschaft & Rollen (N1)
```sql
CREATE TABLE session_members (
  session_id UUID         NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id    VARCHAR(255) NOT NULL,
  role       VARCHAR(20)  NOT NULL DEFAULT 'member',
  added_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  PRIMARY KEY (session_id, user_id),
  CONSTRAINT session_members_role_chk
    CHECK (role IN ('owner', 'member', 'commentator', 'spectator')) -- 017 → 025 (umbenannt)
);
```
Die **Zugriffskontrolle**: wer darf was in welcher Session. `owner/member` editieren + Peer Review; `commentator` (früher `reviewer`) nur kommentieren (kein Edit, keine Peer-Review); `spectator` (früher `viewer`) read-only auf Text+Modell, **ohne** Kommentare — durchgesetzt in REST **und** im Yjs-WS-Schreibpfad. Migration **025** benennt Bestand um (`reviewer→commentator`, `viewer→spectator`). Der Ersteller wird automatisch `owner` (Backfill 014).

### 2.7 session_participants — persistente Autorschaft *(ENTFERNT bei der Migrations-Konsolidierung)*
> ⚠️ **Diese Tabelle existiert nicht mehr.** Bei der Zusammenführung aller Migrationen in `001_init.sql`
> wurde `session_participants` entfernt (Yjs-Awareness-Duplikat). Die Autorschaft „ClientID → Nutzer"
> lebt jetzt **im Yjs-Doc**: live über die **Awareness** (Backend `authorOf()`), und für Dauerhaftigkeit
> über eine **`Y.Map('authors')`** im Doc (z. B. das M10-Autor-Text-Coloring) — kein DB-Table nötig, da
> das Doc ohnehin binär persistiert wird. Der folgende SQL-Block ist nur noch **historisch**.
```sql
CREATE TABLE session_participants (
  session_id   UUID         NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  client_id    BIGINT       NOT NULL,            -- Yjs-ClientID (uint32 → BIGINT)
  user_id      VARCHAR(255) NOT NULL,
  name         VARCHAR(255),
  color        VARCHAR(16),
  last_seen_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  PRIMARY KEY (session_id, client_id)
);
```
Brücke **Yjs-ClientID → echter Nutzer**. Yjs identifiziert Beiträge nur über pro Verbindung wechselnde ClientIDs; diese Tabelle hält die Zuordnung dauerhaft, damit „wer schrieb welche Stelle" (`/authorship`) auch nach Reconnect/Logout beantwortbar bleibt.

### 2.8 change_log — nachlesbarer Schicht-2-Feed (Punkt 3 + A3)
```sql
CREATE TABLE change_log (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  who_user_id  VARCHAR(255) NOT NULL,
  who_name     VARCHAR(255),
  what         VARCHAR(16)  NOT NULL,            -- Text: insert|delete|format · Modell: node.*/edge.*/field.changed
  where_index  INTEGER,                          -- 023: nullable (NULL bei Modell-Events)
  where_length INTEGER,                          -- 023: nullable
  severity     VARCHAR(16),                      -- NULL = Feed; info|warning = Konflikt
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  why_kind     VARCHAR(16),                      -- Migration 018: 'comment' | 'review'
  why_ref      UUID,                             -- Migration 018
  target        VARCHAR(8) NOT NULL DEFAULT 'text', -- 023: 'text' | 'model'
  where_element VARCHAR(255),                     -- 023: elementId (Knoten)
  where_edge    VARCHAR(255),                     -- 023: edgeId (Kante)
  where_field   VARCHAR(255)                      -- 023: geändertes Feld
);
```
Dauerhaftes Gegenstück zu den flüchtigen `change_awareness`/`semantic_conflict`-WS-Events. Speichert **nur Metadaten/Koordinaten** (who/what/where/when, ggf. Schweregrad + „why") — **keinen** Inhalt. Seit **T-BE-Updates** auch für das **Modell** (Schicht 2 auf Knoten/Kanten): `target='model'` + `where_element/edge/field` statt Text-Index. So bleibt „was geschah, während ich weg war" nachladbar (`/changes`), ohne Inhalt zu duplizieren.

### 2.9 session_views — letzter Besuch (M17)
```sql
CREATE TABLE session_views (
  user_id      VARCHAR(255) NOT NULL,
  session_id   UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, session_id)
);
```
Merkt je Nutzer+Session den letzten Besuch — Grundlage für „seit deinem letzten Besuch" (Zähler neue Kommentare/Versionen/Reviews) und den `?since_last_visit`-Filter des Change-Feeds.

### 2.10 notifications — Briefkasten (M17)
```sql
CREATE TABLE notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    VARCHAR(255) NOT NULL,                            -- Empfänger
  session_id UUID REFERENCES sessions(id) ON DELETE CASCADE,
  type       VARCHAR(50) NOT NULL,                             -- new_comment | comment_reply | mention | review_* | conflict | load
  ref_id     UUID,                                             -- Bezug (Kommentar-/Review-ID)
  data       JSONB,                                            -- optionale Zusatzinfos je Typ, z.B. { actor, detail } bei 'load'/'conflict' (Wer + Was, für sprechende Texte)
  read_at    TIMESTAMPTZ,                                      -- NULL = ungelesen
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
Dauerhafte Benachrichtigungen, die **auch abwesende** Nutzer erreichen (anders als Live-WS-Events). Deckt u. a. den **Konflikt-Beleg** ab (`type='conflict'`, A2) sowie die **Lade-/Publish-Benachrichtigung** (`type='load'`, M11): wenn jemand einen Stand in den gemeinsamen Bereich lädt/veröffentlicht, bekommen PRIVAT-Nutzer eine Glocken-Benachrichtigung; das `data`-Feld trägt `{ actor, detail }` (wer + was), damit der Text sprechend ist.

### 2.11 chat_messages — Session-Chat-Verlauf (C5)
```sql
CREATE TABLE chat_messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id    VARCHAR(255) NOT NULL,
  content    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
Persistiert den Begleit-Chat (vorher rein flüchtig). Live-Broadcast via `chat.message` **und** nachladbarer Verlauf (`GET …/chat`).

### 2.12 session_tasks — Aufgaben/Zuständigkeiten (H7)
```sql
CREATE TABLE session_tasks (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  title            TEXT NOT NULL,
  description      TEXT,
  assignee_user_id VARCHAR(255),
  status           VARCHAR(20) NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open', 'in_progress', 'done')),
  created_by       VARCHAR(255) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
Leichte Aufgaben-/To-do-Ebene je Session (Feinkoordination). Anlegen/Ändern = owner/member, lesen = alle Mitglieder, löschen = Ersteller-oder-owner; Live-Events `task.*`.

### 2.13 session_drafts — privates Arbeitsmodell (T-BE-Updates)
```sql
CREATE TABLE session_drafts (
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id    VARCHAR(255) NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  model_json JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (session_id, user_id)            -- ein Entwurf je Nutzer & Session (Upsert)
);
```
Privater, **nicht gesyncter** Arbeitsstand je Nutzer (Migration 026). Kompaktes JSON (kein CRDT-Binary). Wird **bewusst** ins geteilte Doc veröffentlicht (`…/draft/publish`, merge=Editor / replace=owner). Nur der eigene Entwurf (über `user_id` gekeyt).

### 2.14 schema_migrations — Migrations-Protokoll
```sql
CREATE TABLE schema_migrations (
  filename   VARCHAR(255) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
Von `db/migrate.ts` automatisch angelegt; trackt ausgeführte Migrationen per Dateiname → jede läuft genau einmal (§7).

### 2.15 Fremdschlüssel und Kaskadenlöschung
**Alle 11** fachlichen Tabellen referenzieren `sessions(id)` mit `ON DELETE CASCADE`:
```
sessions (id)
   ├── documents · history · comments · reviews (→ review_assignees · review_feedback)
   ├── session_members · session_participants · change_log
   ├── session_views · notifications · chat_messages · session_tasks · session_drafts
```
Feinere Regeln: `comments.parent_id` CASCADE (Antworten mit), `comments.review_id` & `reviews.version_id` `SET NULL` (Objekt bleibt erhalten). → Löschen einer Session räumt **alle** abhängigen Zeilen automatisch ab, kein manueller Code nötig.

---

## 3. Redis — flüchtiger Schnellspeicher

Verbindung: `src/config/redis.ts` — zwei `ioredis`-Instanzen: **`redis`** (Lese-/Schreib + `publish`) und **`subscriber`** (dediziert für Pub/Sub).

### 3.1 `session:{id}:snapshot` — Reconnect-Cache
```
Typ: Binary String (SET mit EX) · TTL: 86400 s (24 h) · Inhalt: Yjs-Snapshot (Buffer)
```
Letzter Dokumentzustand im RAM-Cache → Reconnect in < 1 ms statt 5–50 ms (PostgreSQL-Fallback). Geschrieben beim Debounce-Save und in `writeState`; gelesen in `bindState`. Nach 24 h Inaktivität verfällt der Cache; PostgreSQL füllt ihn bei Bedarf neu.

### 3.2 `presence:{sessionId}:{userId}:{connId}` — Live-Präsenz (M22)
```
Typ: String (SET mit EX), Wert "1" · TTL: 30 s (PRESENCE_TTL) · Heartbeat: alle 10 s
```
**Wer ist gerade live verbunden** — instanzübergreifend. Ein Nutzer mit mehreren Tabs hat mehrere `connId`-Keys. Beim Connect gesetzt, per Heartbeat aufgefrischt, beim Disconnect gelöscht. **Selbstheilend:** crasht eine Instanz, laufen die Keys nach ≤30 s von selbst ab → **kein** Startup-Cleanup nötig (löste den früheren `session:{id}:users`-Set ab). Abruf via `SCAN MATCH presence:{id}:*` + Dedup über `userId` in `GET /api/sessions/:id` (`active_users`) und `GET /api/sessions` (je Session).

### 3.3 `session:{id}:events` — Pub/Sub-Kanal
```
Typ: Pub/Sub (PUBLISH/SUBSCRIBE) · kein gespeicherter Wert
Inhalt: JSON-Events, z. B. { "type": "new_comment", "payload": { ... } }
```
Verteilt Live-Broadcasts (Kommentare, Reviews, Konflikte, Chat, Aufgaben, Rolle …) **instanzübergreifend**. `broadcastToSession` published; jede Instanz hat den Kanal abonniert und leitet an ihre lokalen WS-Clients weiter.

### 3.4 `invite:{token}` — Einladungs-Token (N1/C3)
```
Typ: String (SET mit EX), Wert = JSON { sessionId, role } · TTL: INVITE_TTL_SECONDS (Default 7 Tage)
```
Beitritts-Flow: `POST …/invite { role }` erzeugt den Token, `POST …/join { token }` löst ihn ein und legt den Nutzer mit der vorgesehenen Rolle als Mitglied an.

---

## 4. Das Yjs-Binärformat (BYTEA)

Yjs kodiert den Dokumentzustand als **kompaktes Binärformat** (`Uint8Array`) — nicht als Text. Es enthält den Inhalt aller Yjs-Strukturen (`Y.Text`, `Y.Map`, `Y.Array`), den CRDT-State-Vector und die kausale Abhängigkeitsstruktur (für Merges bei Reconnect).

```
Yjs-Dokument ──Y.encodeStateAsUpdate──▶ Uint8Array ──Buffer.from──▶ Buffer
   Buffer ──▶ redis.set(key, buffer, 'EX', TTL)   (Redis BINARY STRING)
   Buffer ──▶ db.query('... $1 ...', [buffer])      (PostgreSQL BYTEA)
   Laden: redis.getBuffer / db.query ──▶ Buffer ──Y.applyUpdate──▶ Yjs-Dokument
```
**Warum nicht JSON?** Der CRDT-State-Vector ist nicht als JSON serialisierbar, und das Binärformat ist deutlich kompakter. **Wichtig:** Da der *ganze* Doc kodiert wird, werden künftige strukturierte Modelldaten (`Y.Map`/`Y.Array`, M11) automatisch mitgesichert — ohne Schemaänderung.

---

## 5. Persistenz-Strategie im Betrieb

Eine gemeinsame Helferfunktion `persistSnapshot(sessionId, ydoc, bumpVersion?)` kapselt „kodieren → Redis-SET + PostgreSQL-UPSERT"; sie wird an drei Stellen genutzt:

### 5.1 bindState — Laden beim Verbinden
Erster Client einer Session: `redis.getBuffer(snapshot)` → Treffer (< 1 ms) `Y.applyUpdate`; Miss → PostgreSQL-Fallback (`SELECT content_snapshot …`), danach Redis neu füllen; keine Zeile → leeres Dokument (neue Session).

### 5.2 Debounce — kontinuierliches Speichern
`ydoc.on('update')` startet einen 5-s-Timer (bei jeder Änderung zurückgesetzt). Nach 5 s Stille: `persistSnapshot(...)` (Redis + PostgreSQL parallel via `Promise.all`). DB-Fehler werden geloggt, nicht geworfen — Redis hat den Stand, der nächste Zyklus/`writeState` versucht es erneut. **Versions-Bump:** nein (laufender Save).

### 5.3 writeState — finaler Snapshot
Letzter Client disconnectet: Debounce canceln → `persistSnapshot(..., bumpVersion=true)` (erhöht `documents.version`) → automatischer History-Eintrag (`createVersion(..., 'system')`). So entsteht beim Session-Ende immer ein Versionsstand.

---

## 6. Transaktionen und Advisory Locks

**Session-Erstellung (Transaktion):** `INSERT sessions` + `INSERT documents` + `INSERT session_members (owner)` laufen in **einer** Transaktion (`BEGIN`/`COMMIT`); schlägt etwas fehl → `ROLLBACK`. Es kann keine Session ohne Dokument **und** ohne Owner existieren.

**Versionsnummern (Advisory Lock):** `history.service.ts` sichert gleichzeitige `createVersion`-Aufrufe mit `pg_advisory_xact_lock(hashtext($1)::bigint)` je `sessionId` — sonst könnten zwei gleichzeitige Disconnects dieselbe `version_number` vergeben. Der Lock wird beim COMMIT automatisch freigegeben. (`::bigint` erweitert den 32-bit-`hashtext` auf 64-bit → geringere Kollisionswahrscheinlichkeit.)

---

## 7. Migrations-System

`db/migrate.ts` ist ein idempotenter, getrackter Runner: legt `schema_migrations` an, liest **nur** `db/migrations/*.sql` (alphabetisch sortiert), führt jede **genau einmal** aus (per Dateiname getrackt) und protokolliert sie. Mehrfacher Aufruf ist harmlos (Docker-Startskript-tauglich).

**Aktueller Stand: `001`–`028`** (28 Migrationen). Die Historie ist *append-only* — bereits gelaufene Migrationen werden **nie** umgeschrieben (sonst divergieren bestehende DBs). Die **konsolidierte End-Form** aller Tabellen steht in [`db/schema.sql`](../db/schema.sql) (nur Lese-Referenz, wird **nicht** vom Runner ausgeführt; gegen das migrierte Schema `pg_dump`-validiert).

---

## 8. Präsenz & flüchtige Zustände

Nicht alles wird persistiert — bewusst:
- **Cursor/Selektion (Telepointer)** leben nur im Yjs-**Awareness**-Relay (RAM), nicht in der DB.
- **Live-Präsenz** („wer ist gerade da") liegt in den **TTL-Präsenz-Keys** (§3.2) — selbstheilend, **kein** Startup-Cleanup nötig (der frühere `session:*:users`-Set samt Startup-Bereinigung entfällt).
- **Schicht-2-Live-Events** (`change_awareness`/`semantic_conflict`) sind flüchtig (Broadcast) — ihr **dauerhaftes** Gegenstück ist `change_log` (§2.8).

---

## 9. Datenlöschung, Kaskadierung & DSGVO

**Session löschen:** `DELETE /api/sessions/:id` (nur Owner) entfernt die Session-Zeile → PostgreSQL kaskadiert auf **alle** abhängigen Tabellen (§2.15). Redis-Keys (`snapshot`, Präsenz) räumt der Handler zusätzlich explizit ab bzw. sie verfallen per TTL.

**Aufbewahrung (Art. 5):** `pruneInactiveSessions(months)` löscht inaktive Sessions (→ CASCADE); `pruneOldChangeLog(days)` begrenzt den Change-Feed.

**Recht auf Löschung (Art. 17):** Da Nutzer-IDs extern sind (kein `users`-FK), läuft Löschung über **Anonymisierung** (`anonymizeUser`): personenbezogene IDs werden projektweit durch einen Platzhalter ersetzt bzw. persönliche Einträge gelöscht. Abgedeckt sind **alle** nutzerbezogenen Spalten: `sessions.created_by`, `comments.author_id/resolved_by`, `reviews.requester_id`, **`review_feedback.author_id`** (anonymisiert) + **`review_assignees`** (gelöscht), `history.author_id`, `notifications`/`session_views`/`session_members` (gelöscht), `session_participants`, `change_log.who_user_id`, `chat_messages.user_id`, `session_tasks.created_by/assignee_user_id`, **`session_drafts`** (gelöscht). **Regel:** jede neue nutzerbezogene Tabelle hier *und* in `/me/export` (Art. 15) nachziehen.

---

## 10. Zusammenfassung: Was wird wo gespeichert

| Daten | Redis | PostgreSQL | Lebensdauer |
|---|---|---|---|
| Yjs-Dokumentzustand | ✅ `snapshot` (TTL 24 h) | ✅ `documents.content_snapshot` | Redis 24 h · PG dauerhaft |
| Live-Präsenz (wer ist da) | ✅ `presence:*` (TTL 30 s) | ✗ | bis Disconnect / ≤30 s nach Crash |
| Cursor/Telepointer | ✗ (Awareness-RAM) | ✗ | nur live |
| Session-Metadaten + Kommentar-Schalter | ✗ | ✅ `sessions` | dauerhaft |
| Dokument-Versionen | ✗ | ✅ `history` | dauerhaft |
| Kommentare / Threads | ✗ | ✅ `comments` | dauerhaft |
| Reviews + Feedback | ✗ | ✅ `reviews` | dauerhaft |
| Mitgliedschaft + Rollen | ✗ | ✅ `session_members` | dauerhaft |
| Autorschaft (ClientID→Nutzer) | ✗ | ✅ `session_participants` | dauerhaft |
| Change-Feed (Schicht 2) | flüchtig (WS) | ✅ `change_log` | dauerhaft |
| Letzter Besuch | ✗ | ✅ `session_views` | dauerhaft |
| Benachrichtigungen | ✗ | ✅ `notifications` | dauerhaft |
| Chat-Verlauf | flüchtig (WS) | ✅ `chat_messages` | dauerhaft |
| Aufgaben | flüchtig (WS) | ✅ `session_tasks` | dauerhaft |
| Einladungs-Token | ✅ `invite:*` (TTL 7 d) | ✗ | bis Beitritt / Ablauf |
| Live-Broadcasts | Pub/Sub `events` | ✗ | transient |
| Migrations-Protokoll | ✗ | ✅ `schema_migrations` | dauerhaft |
