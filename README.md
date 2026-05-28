# Projekt 5 – Co-Working-Umgebung

THM MNI · Abgabe: 14. Juli 2026

Kollaborativer Backend-Service für Echtzeit-Zusammenarbeit in SQL-Playground und Modellierungstool.  
Basiert auf **Yjs CRDT** + **WebSocket** für konfliktfreie Synchronisation, **PostgreSQL** für persistente Speicherung und **Redis** als schnellen Cache.

---

## Schnellstart

```bash
cp .env.example .env
docker-compose up
```

Der Server startet auf Port `3000`. Alle drei Services (Node.js, PostgreSQL, Redis) werden automatisch gestartet und die Datenbankmigrationen laufen beim Start durch.

### Ohne Docker (lokale Entwicklung)

```bash
npm install
npm run dev        # Hot-Reload via ts-node-dev
```

Voraussetzung: laufende PostgreSQL- und Redis-Instanz (Verbindungsdaten in `.env` setzen).

---

## Umgebungsvariablen

Alle Variablen aus `.env.example` kopieren und anpassen:

| Variable | Beschreibung | Standard |
|---|---|---|
| `PORT` | HTTP- und WebSocket-Port | `3000` |
| `CORS_ORIGIN` | Erlaubte Origin für CORS | `http://localhost:5173` |
| `DB_HOST` | PostgreSQL-Host | `postgres` |
| `DB_PORT` | PostgreSQL-Port | `5432` |
| `DB_USER` | Datenbankbenutzer | `postgres` |
| `DB_PASSWORD` | Datenbankpasswort | — |
| `DB_NAME` | Datenbankname | `coworking` |
| `REDIS_HOST` | Redis-Host | `redis` |
| `REDIS_PORT` | Redis-Port | `6379` |
| `AUTH_SERVICE_URL` | Token-Validierungs-Endpoint von Projekt 1 | *(leer = Dev-Modus)* |

**Dev-Modus:** Ist `AUTH_SERVICE_URL` nicht gesetzt, akzeptiert der Server alle Anfragen ohne Token-Prüfung und verwendet `dev-user` als Fallback-Identität.

---

## REST API

Alle Endpunkte unter `/api` benötigen im Produktivbetrieb einen `Authorization: Bearer <token>`-Header.  
Im Dev-Modus (kein `AUTH_SERVICE_URL`) entfällt die Authentifizierung.

### Health

| Methode | Pfad | Beschreibung |
|---|---|---|
| `GET` | `/health` | Serverstatuscheck — kein Token nötig |

**Response:**
```json
{ "status": "ok" }
```

---

### Sessions

| Methode | Pfad | Beschreibung |
|---|---|---|
| `POST` | `/api/sessions` | Neue Kollaborationssession erstellen |
| `GET` | `/api/sessions/:id` | Session und aktive Nutzer abrufen |

**POST /api/sessions**

```json
// Body
{ "name": "Meine Session", "created_by": "user-id" }

// Response 201
{
  "id": "uuid",
  "name": "Meine Session",
  "created_by": "user-id",
  "created_at": "2026-05-28T10:00:00.000Z"
}
```

**GET /api/sessions/:id**

```json
// Response 200
{
  "id": "uuid",
  "name": "Meine Session",
  "created_by": "user-id",
  "created_at": "2026-05-28T10:00:00.000Z",
  "active_users": ["dev-user", "user-xyz"]
}
```

---

### Versionsverlauf (M7)

| Methode | Pfad | Beschreibung |
|---|---|---|
| `GET` | `/api/sessions/:id/history` | Alle Versionen auflisten |
| `GET` | `/api/sessions/:id/history/:version` | Bestimmte Version laden |
| `GET` | `/api/sessions/:id/history/diff?from=1&to=2` | Zeilenweisen Diff berechnen |
| `POST` | `/api/sessions/:id/history` | Version manuell speichern |

Query-Parameter für die Liste: `?limit=50&offset=0` (Standard: limit=50)

**GET /api/sessions/:id/history/diff**

```json
// Response 200
{
  "from": 1,
  "to": 2,
  "diff": ["- alte Zeile", "+ neue Zeile"]
}
```

---

### Kommentare (M8)

| Methode | Pfad | Beschreibung |
|---|---|---|
| `POST` | `/api/sessions/:id/comments` | Kommentar anlegen |
| `GET` | `/api/sessions/:id/comments` | Alle Kommentare der Session |
| `DELETE` | `/api/comments/:id` | Eigenen Kommentar löschen (403 bei fremden) |

**POST /api/sessions/:id/comments**

```json
// Body
{
  "content": "Hier fehlt ein JOIN",
  "position": { "line": 5, "character": 12 }   // optional
}

// Response 201
{
  "id": "uuid",
  "session_id": "uuid",
  "author_id": "user-id",
  "content": "Hier fehlt ein JOIN",
  "position": { "line": 5, "character": 12 },
  "created_at": "2026-05-28T10:00:00.000Z"
}
```

Neue Kommentare werden sofort als WebSocket-Event `new_comment` an alle verbundenen Clients der Session gesendet.

---

### Peer Review (M9)

| Methode | Pfad | Beschreibung |
|---|---|---|
| `POST` | `/api/reviews` | Review-Anfrage stellen |
| `POST` | `/api/reviews/:id/feedback` | Feedback geben |
| `GET` | `/api/reviews/:id` | Status und Feedback abrufen |

Status-Workflow: `offen` → `abgeschlossen`  
Einmal abgeschlossene Reviews können nicht überschrieben werden.

**POST /api/reviews**

```json
// Body
{ "sessionId": "uuid", "versionId": "uuid" }   // versionId optional

// Response 201
{
  "id": "uuid",
  "session_id": "uuid",
  "requester_id": "user-id",
  "reviewer_id": null,
  "status": "offen",
  "feedback": null,
  "created_at": "2026-05-28T10:00:00.000Z"
}
```

**POST /api/reviews/:id/feedback**

```json
// Body
{ "feedback": "Sieht gut aus, kleiner Tippfehler in Zeile 3" }

// Response 200
{
  "id": "uuid",
  "status": "abgeschlossen",
  "reviewer_id": "user-id",
  "feedback": "Sieht gut aus, kleiner Tippfehler in Zeile 3",
  ...
}
```

Review-Events (`review.created`, `review.feedback_added`) werden live an alle Session-Teilnehmer gesendet.

---

## WebSocket-Protokoll

### Verbindung aufbauen

```
ws://localhost:3000/sync/<sessionId>
```

Im Produktivbetrieb mit Token:
```
ws://localhost:3000/sync/<sessionId>?token=<JWT>
```

Die Session-ID muss eine gültige UUID sein und in der Datenbank existieren — sonst wird die Verbindung sofort getrennt.

### Yjs-Synchronisation

Der Server verwendet das Standard-y-websocket-Protokoll. Clients nutzen einfach den `WebsocketProvider` aus dem `y-websocket`-Paket:

```js
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';

const ydoc = new Y.Doc();
const provider = new WebsocketProvider(
  'ws://localhost:3000',
  sessionId,       // entspricht dem docName
  ydoc
);

const text = ydoc.getText('content'); // gemeinsamer Textbereich
```

### Awareness (Cursor-Positionen)

Cursor-Positionen und Nutzernamen werden über den eingebauten Awareness-Mechanismus von Yjs synchronisiert — kein zusätzliches Protokoll nötig.

### Server-seitige Events (JSON)

Neben den Yjs-Binärnachrichten sendet der Server folgende JSON-Events:

| Event | Auslöser |
|---|---|
| `{ "type": "new_comment", "payload": {...} }` | Neuer Kommentar erstellt |
| `{ "type": "review.created", "payload": {...} }` | Review-Anfrage gestellt |
| `{ "type": "review.feedback_added", "payload": {...} }` | Feedback abgegeben |

---

## Persistenz-Strategie

```
Yjs-Update
    │
    ├─ Debounce 500ms ──► Redis (Snapshot, 24h TTL)
    │                          └─► PostgreSQL (documents-Tabelle)
    │
    └─ Letzter Disconnect ──► Redis + PostgreSQL (UPSERT, version++)
                                   └─► history-Tabelle (automatische Versionierung)
```

**Reconnect-Verhalten:**
1. Redis-Cache vorhanden (< 24h) → Snapshot in < 1ms geladen
2. Redis leer (nach Server-Neustart) → Fallback auf PostgreSQL, danach wieder in Redis gecacht
3. Server-Start: alle `session:*:users`-Sets werden bereinigt (keine Geister-User nach Crash)

---

## Datenbankmigrationen

Migrationen liegen in `db/migrations/` und werden beim Start automatisch ausgeführt:

```bash
npm run migrate    # manuell ausführen
```

| Migration | Inhalt |
|---|---|
| `001_initial_schema.sql` | sessions, documents, comments, reviews, history |
| `002_update_reviews_requester_reviewer.sql` | reviewer_id-Feld |
| `003_history_fields.sql` | Felder für Versionsverlauf |
| `004_documents_unique_session.sql` | UNIQUE-Constraint für UPSERT |

---

## Tests ausführen

```bash
npm test               # alle Tests (Jest, einmalig)
npm run test:watch     # Watch-Modus
```

9 Test-Suiten, 111 Tests. Kein laufender Docker nötig — DB und Redis werden vollständig gemockt.

**Manueller Smoketest** (erfordert laufenden Server):

1. `test/awareness-test.html` in zwei Browser-Tabs öffnen
2. Gleiche Session-ID eingeben und verbinden
3. In Tab A tippen → Änderung erscheint in Tab B in < 100ms
4. Server neustarten → Inhalt nach Reconnect noch vorhanden

---

## Meilensteine

| # | Titel | Status |
|---|---|---|
| M1 | Projektstruktur | ✅ |
| M2 | Datenbankschema | ✅ |
| M3 | API Gateway | ✅ |
| M4 | WebSocket + Yjs | ✅ |
| M5 | Echtzeit-Sync | ✅ |
| M6 | Sync-Persistenz | ✅ |
| M7 | Versionsverlauf | ✅ |
| M8 | Kommentar-Service | ✅ |
| M9 | Peer-Review | ✅ |
| M10 | SQL Playground kollaborativ | ⬜ <!-- TODO: nach M10-Integration auf ✅ setzen --> |
| M11 | Modellierungstool kollaborativ | ⬜ <!-- TODO: nach M11-Integration auf ✅ setzen --> |
| M12 | Auth-Anbindung Projekt 1 | 🔶 <!-- TODO: AUTH_SERVICE_URL von Projekt 1 eintragen --> |
| M13 | Tests abgeschlossen | ✅ |
| M14 | Dokumentation fertig | ⬜ |
| M15 | Demo vorbereitet | ⬜ |

---

## Projektstruktur

```
src/
├── index.ts                        # Einstiegspunkt (HTTP + WebSocket)
├── app.ts                          # Express-App (Middleware, Routing)
├── config/
│   ├── db.ts                       # PostgreSQL Connection Pool
│   └── redis.ts                    # Redis Client + Pub/Sub
├── middleware/
│   ├── auth.ts                     # Token-Validierung (M12)
│   └── errorHandler.ts             # Zentrales Fehler-Handling
├── services/
│   ├── sessions/routes.ts          # Session CRUD
│   ├── websocket/controller.ts     # Yjs + Persistenz + Broadcast
│   ├── history/                    # Versionsverlauf (M7)
│   ├── comments/                   # Kommentar-Service (M8)
│   └── reviews/                    # Peer-Review (M9)
├── types/                          # TypeScript-Interfaces
└── __tests__/                      # Jest-Testsuiten
db/
└── migrations/                     # SQL-Migrationen
test/
└── awareness-test.html             # Manueller Browser-Test
```
