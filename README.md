# Co-Working-Umgebung – Kollaborativer Backend-Dienst

> Teamprojekt im Praktikum Wirtschaftsinformatik (Sommersemester 2026) an der THM (Technische Hochschule Mittelhessen), Fachbereich MNI.

Kollaborativer Backend-Dienst, der aus einem Einzelnutzer-Werkzeug ein Co-Working-Werkzeug macht: mehrere Nutzer bearbeiten dieselben Inhalte in Echtzeit und nachvollziehbar. Als Testfall dienen der **SQL Playground** und das **Modellierungstool**. Grundlage sind **Yjs-CRDT** + **WebSocket** für konfliktfreie Synchronisation, **PostgreSQL** für die Persistenz und **Redis** als schneller Session-Cache und Pub/Sub.

![Architektur](docs/images/architektur.svg)

---

## Team

Entwickelt im Team von fünf Personen: Michael Albach (Projektleitung), Egemen Demir, Silas Teutschländer, Alex Roy Nyamsi Nitchougno und Pierre Simon Oyono Essam.

Diese öffentliche Version ist eine bereinigte Kopie des internen Team-Repositorys (ohne interne Arbeitsdokumente und Fremdliteratur). Die Commit-Historie aller Beteiligten ist erhalten.

---

## Was der Dienst kann

- **Echtzeit-Bearbeitung** (SQL-Text und/oder Diagramm-Modell), konfliktfrei über CRDT
- **Rollen & Zugriff** je Session (owner/member/commentator/spectator), durchgesetzt in REST **und** im WebSocket-Schreibpfad
- **Awareness:** fremde Cursor, Autoren-Zuordnung, Change-Feed und semantische Konflikterkennung (Schicht 2)
- **Versionsverlauf** (geteilte + private Stände, Diff, Wiederherstellung) und **privates Arbeitsmodell** mit Veröffentlichen
- **Kommentare** (Threads, Auflösen, @-Erwähnungen) und **Peer-Review** (mehrere Reviewer, gezielte Adressierung)
- **Koordination:** Aufgaben, synchroner Chat, dauerhafte Benachrichtigungen
- **Datenhoheit:** Export von Session- und Nutzerdaten (DSGVO Art. 15)

---

## Schnellstart

```bash
cp .env.example .env
docker-compose up
```

Der Server läuft auf Port `3000`; Node.js, PostgreSQL und Redis starten zusammen, die Migrationen laufen beim Start durch.

**Ohne Docker (lokale Entwicklung):**

```bash
npm install
npm run dev          # Hot-Reload; setzt laufende PostgreSQL- und Redis-Instanz voraus
```

---

## Umgebungsvariablen

Alle Variablen aus `.env.example` kopieren und anpassen:

| Variable | Beschreibung | Standard |
|---|---|---|
| `PORT` | HTTP- und WebSocket-Port | `3000` |
| `CORS_ORIGIN` | erlaubte Origin für CORS | `http://localhost:5173` |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | PostgreSQL-Verbindung | `postgres` / `5432` / `postgres` / — / `coworking` |
| `REDIS_HOST` / `REDIS_PORT` | Redis-Verbindung | `redis` / `6379` |
| `AUTH_SERVICE_URL` | Token-Validierungs-Endpoint von Projekt 1 | *(leer = Dev-Modus)* |

---

## Betriebsmodi

- **Standalone (Dev):** Ohne `AUTH_SERVICE_URL` entfällt die Token-Prüfung, alle Anfragen gelten als `dev-user`. Für Entwicklung und die eigenständige Nutzung.
- **An Projekt 1 angebunden:** Mit gesetztem `AUTH_SERVICE_URL` wird jeder Aufruf gegen die Auth-Schnittstelle von Projekt 1 validiert. Details: [`docs/Integrationsleitfaden-Projekt1.md`](docs/Integrationsleitfaden-Projekt1.md).

---

## Dokumentation

| Dokument | Inhalt |
|---|---|
| [`docs/API-und-Nutzungshandbuch.md`](docs/API-und-Nutzungshandbuch.md) | Start, Anbindung, Kernabläufe **und** vollständige Endpunkt-/Event-Referenz |
| [`docs/Datenhaltung.md`](docs/Datenhaltung.md) | Datenmodell fachlich erklärt: Tabellen, Redis-Nutzung, Transaktionen |
| [`docs/Integrationsleitfaden-Projekt1.md`](docs/Integrationsleitfaden-Projekt1.md) | Ankopplung an die Plattform aus Projekt 1 |
| [`docs/Projektstruktur.md`](docs/Projektstruktur.md) | Aufbau des Repositories |
| [`contracts/be-contract.ts`](contracts/be-contract.ts) | maschinengeprüfte Schnittstellen-Typen (ins Frontend kopieren) |
| [`doku-latex/`](doku-latex/) | wissenschaftliche Projektausarbeitung (LaTeX-Quellen) |

### Diagramme

| | |
|---|---|
| ![ER-Diagramm](docs/images/er-diagramm.svg) | ![WebSocket-Datenfluss](docs/images/websocket-datenfluss.svg) |
| ER-Diagramm (PostgreSQL) | WebSocket-Datenfluss |
| ![CRDT-Konfliktlösung](docs/images/crdt-konfliktloesung.svg) | ![Service-Router](docs/images/service-router.svg) |
| CRDT-Konfliktlösung | Services und Router |

Weitere Diagramme (Middleware-Kette, Review-Workflow, Session-Lebenszyklus, Docker-Setup, Auth-Anbindung) liegen in [`docs/images/`](docs/images/).

---

## Technologie-Stack

Node.js 20 / TypeScript · Express + `ws` · Yjs + `y-websocket` · PostgreSQL · Redis · Helmet, Rate-Limiting und Prometheus-Metriken für den Betrieb.

---

## Tests

```bash
npm test               # alle Tests (Jest, einmalig)
npm run test:watch     # Watch-Modus
```

**305 Tests in 27 Suiten.** Kein laufender Docker nötig — PostgreSQL und Redis werden vollständig gemockt; die Tests laufen bei jedem Push (GitHub Actions).

---

## Datenbank

Das Schema ist in einer konsolidierten Migration abgelegt (`db/migrations/001_init.sql`, 14 Tabellen) und läuft beim Start automatisch. Manuell:

```bash
npm run migrate
```

---

## npm-Skripte (Auswahl)

| Skript | Zweck |
|---|---|
| `npm run dev` | Entwicklungsserver mit Hot-Reload |
| `npm run build` / `npm start` | kompilieren / kompiliert starten |
| `npm run migrate` | Datenbankmigration ausführen |
| `npm test` | Testsuite |
| `npm run mock:auth` | lokalen Auth-Mock starten (Projekt-1-Anbindung testen) |
| `npm run retention` / `anonymize-user` | DSGVO-Wartungsjobs |

---

## Projektstruktur

```
src/          Backend-Quellcode (services/ je fachlicher Bereich)
db/           Schema, Migration, Wartungsjobs
contracts/    Schnittstellen-Typen fürs Frontend
docs/         Dokumentation und Diagramme
doku-latex/   Projektausarbeitung (LaTeX)
deploy/       Betrieb (nginx, Backup, Betriebshandbuch)
```

Vollständig beschrieben in [`docs/Projektstruktur.md`](docs/Projektstruktur.md).

---

## Stand

Das Backend ist funktional abgeschlossen und durch 305 Tests abgesichert. Der SQL Playground (M10) ist integriert, das Modellierungstool (M11) als vorführbarer Stand eingefroren, die Auth-Anbindung (M12) als Middleware bereit. Ein Lasttest über 1.000 gleichzeitige WebSocket-Verbindungen wurde bestanden.
