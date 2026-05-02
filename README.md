# Praktikum-Wirtschaftsinformatik

# Projekt 5 – Co-Working-Umgebung

THM MNI · Abgabe: 14. Juli 2026

## Setup

```bash
cp .env.example .env
docker-compose up
```

## Entwicklung (ohne Docker)

```bash
npm install
npm run dev
```

## Health-Check

```bash
curl http://localhost:3000/health
```

## Meilensteine

| #   | Titel                          | Status |
| --- | ------------------------------ | ------ |
| M1  | Projektstruktur                | ✅     |
| M2  | Datenbankschema                | ✅     |
| M3  | API Gateway                    | ✅     |
| M4  | WebSocket + Yjs                | ⬜     |
| M5  | Echtzeit-Sync                  | ⬜     |
| M6  | Sync-Persistenz                | ⬜     |
| M7  | Versionsverlauf                | ⬜     |
| M8  | Kommentar-Service              | ⬜     |
| M9  | Peer-Review                    | ⬜     |
| M10 | SQL Playground kollaborativ    | ⬜     |
| M11 | Modellierungstool kollaborativ | ⬜     |
| M12 | Auth-Anbindung Projekt 1       | ⬜     |
