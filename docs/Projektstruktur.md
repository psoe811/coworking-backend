# Projektstruktur

Diese Übersicht erklärt den Aufbau des Repositories. Zwei Blickwinkel: **was ins Abgabe-Paket gehört** (Kern-Deliverable) und **was rein intern/lokal** ist und beim Packen wegfällt.

---

## Überblick (Top-Level)

```
.
├── src/                     # Backend-Quellcode (TypeScript)  ← Kern
├── db/                      # DB-Schema, Migration, Wartungsjobs
├── contracts/               # be-contract.ts (Schnittstellen-Typen fürs FE)
├── docs/                    # Abgabe-Dokumentation (dieses Verzeichnis)
├── deploy/                  # Betrieb: nginx, Backup, Betriebshandbuch
├── public/                  # eingebetteter SQL-Playground (Demo/Dev)
├── test/                    # Lasttest + manuelle Browser-Testseiten
├── scripts/                 # Hilfsskripte (Rollen-Seed)
├── MaxGraphTest-Flat-Copies/# M11-Frontend als eingefrorene Kopie (P1)
├── Dockerfile               # Backend-Image
├── docker-compose*.yml      # lokal / prod / override
├── values.yaml              # Kubernetes/ArgoCD-Konfig (Plattform-Anbindung Projekt 1)
├── .github/workflows/       # CI: Docker-Image → GHCR (bei Merge auf main)
├── package.json             # Abhängigkeiten + npm-Skripte
├── tsconfig.json            # TypeScript-Konfiguration
├── jest.config.js           # Test-Konfiguration
├── README.md                # Einstieg
│
├── MaxGraphTest/            # ⟶ lokales Test-Hilfsrepo (gitignored, NICHT in der Abgabe)
├── documents/              # ⟶ interne Arbeitsdokumente (NICHT in der Abgabe)
├── node_modules/           # ⟶ npm-Abhängigkeiten (via npm install)
└── dist/                   # ⟶ Build-Output (via npm run build)
```

---

## Backend-Quellcode (`src/`)

Der Server folgt der Konvention **„ein fachlicher Bereich = ein Ordner"** unter `services/`. Jeder Service enthält seine HTTP-Routen (`routes.ts` bzw. `controller.ts`) und seine Fachlogik (`*.service.ts`, Tracker u. a.).

```
src/
├── index.ts                 # Einstiegspunkt: startet HTTP- + WebSocket-Server
├── app.ts                   # Express-App (Middleware-Kette, Routing)
├── config/                  # db.ts · redis.ts · logger.ts · settings.ts
├── middleware/              # auth · authorization (Rollen) · errorHandler · httpMetrics · validateParams
├── services/
│   ├── sessions/            # Sessions, Mitglieder, Rollen, Einladungen
│   ├── websocket/           # Yjs-Sync, Persistenz, Broadcast, Read-only-Durchsetzung
│   ├── collaboration/       # Schicht 2: Change-/Konflikt-Tracker + Modell-Typen
│   ├── history/             # Versionsverlauf (zwei Eimer, Restore)
│   ├── drafts/              # privates Arbeitsmodell + Veröffentlichen
│   ├── comments/            # Kommentare, Threads, Auflösen
│   ├── reviews/             # Peer-Review (Multi-Reviewer, Adressierung)
│   ├── changelog/           # Change-Feed (nachlesbar)
│   ├── notifications/       # dauerhafte Benachrichtigungen
│   ├── tasks/               # Aufgaben-Koordination
│   ├── chat/                # synchroner Chat (+ Verlauf)
│   ├── export/              # Session-/Nutzer-Export (DSGVO)
│   ├── dataGovernance/      # Aufbewahrung/Anonymisierung
│   └── health/              # Readiness- und Metrik-Endpunkte
├── types/                   # auth · model · roles · y-websocket-Typen
├── utils/                   # asyncHandler · broadcast · http · pagination · validation
└── __tests__/               # Jest-Suiten (27 Suiten, 305 Tests)
```

---

## Weitere Verzeichnisse

| Verzeichnis | Inhalt |
|---|---|
| `db/` | `migrations/001_init.sql` (konsolidiertes Schema, 14 Tabellen) · `migrate.ts` · `schema.sql` · `retention.ts` / `anonymize-user.ts` (DSGVO-Jobs) · `seed-roles.sql` |
| `contracts/` | `be-contract.ts` (maschinengeprüfte Schnittstellen-Typen zum Kopieren ins Frontend) · `README.md` |
| `docs/` | `API-und-Nutzungshandbuch.md` · `Integrationsleitfaden-Projekt1.md` · `Projektstruktur.md` |
| `deploy/` | `nginx.conf` (Reverse-Proxy/TLS-Referenz) · `backup.sh` · `RESTORE-DRILL.md` · `BETRIEB.md` (Betriebshandbuch) |
| `public/` | `playground.html` + gebündelter Editor — eingebetteter SQL-Playground für Demo/Dev |
| `test/` | `loadtest.js` (Lasttest) · `mock-auth-service.ts` (Auth-Mock) · `awareness-test.html` / `volltest.html` (manuelle Tests) |
| `scripts/` | `seed-roles.sh` (stabile Session-Links fürs Rollen-Testen) |

---

## Abgabe-Paket: was bleibt, was fällt weg

Das Abgabe-Paket entsteht als **Export** (`git archive`), das getrackte Dateien liefert und Gitignoriertes automatisch auslässt.

| Bleibt (Kern-Deliverable) | Fällt weg |
|---|---|
| `src/`, `db/`, `contracts/`, `docs/`, `deploy/` | `documents/` (interne Arbeitsdokumente) |
| `Dockerfile`, `docker-compose*.yml`, `values.yaml`, `.github/workflows/`, `package.json`, `tsconfig.json` | `MaxGraphTest/` (lokales Test-Hilfsrepo, gitignored) |
| `README.md`, `public/`, `test/`, `scripts/` | `node_modules/`, `dist/` (regenerierbar) |
| `MaxGraphTest-Flat-Copies/` (M11-Frontend, eingefroren) | `.git/` (nicht im Export enthalten) |

> Hinweis: `MaxGraphTest/` ist bereits per `.gitignore` ausgeschlossen und liegt nicht in der Versionshistorie — es ist rein lokal und muss nicht „entfernt" werden.
