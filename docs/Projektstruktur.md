# Projektstruktur

Diese Übersicht erklärt den Aufbau des Repositories.

---

## Überblick (Top-Level)

```
.
├── src/                     # Backend-Quellcode (TypeScript)  ← Kern
├── db/                      # DB-Schema, Migration, Wartungsjobs
├── contracts/               # be-contract.ts (Schnittstellen-Typen fürs FE)
├── docs/                    # Dokumentation + Diagramme (dieses Verzeichnis)
├── doku-latex/              # Projektausarbeitung (LaTeX-Quellen)
├── deploy/                  # Betrieb: nginx, Backup, Betriebshandbuch
├── public/                  # eingebetteter SQL-Playground (Demo/Dev)
├── test/                    # Lasttest + manuelle Browser-Testseiten
├── scripts/                 # Hilfsskripte (Rollen-Seed)
├── Dockerfile               # Backend-Image
├── docker-compose*.yml      # lokal / prod / override
├── values.yaml              # Kubernetes/ArgoCD-Konfig (Plattform-Anbindung Projekt 1)
├── .github/workflows/       # CI: Docker-Image → GHCR (bei Merge auf main)
├── package.json             # Abhängigkeiten + npm-Skripte
├── tsconfig.json            # TypeScript-Konfiguration
├── jest.config.js           # Test-Konfiguration
├── README.md                # Einstieg
│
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
| `docs/` | `API-und-Nutzungshandbuch.md` · `Datenhaltung.md` · `Integrationsleitfaden-Projekt1.md` · `Projektstruktur.md` · `images/` (Architektur- und Ablaufdiagramme) |
| `doku-latex/` | LaTeX-Quellen der Projektausarbeitung (Kapitel, Anhang, Abbildungen) |
| `deploy/` | `nginx.conf` (Reverse-Proxy/TLS-Referenz) · `backup.sh` · `RESTORE-DRILL.md` · `BETRIEB.md` (Betriebshandbuch) |
| `public/` | `playground.html` + gebündelter Editor — eingebetteter SQL-Playground für Demo/Dev |
| `test/` | `loadtest.js` (Lasttest) · `mock-auth-service.ts` (Auth-Mock) · `awareness-test.html` / `volltest.html` (manuelle Tests) |
| `scripts/` | `seed-roles.sh` (stabile Session-Links fürs Rollen-Testen) |
