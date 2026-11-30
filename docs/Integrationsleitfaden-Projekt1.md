# Integrationsleitfaden — Anbindung an Projekt 1

Dieses Dokument beschreibt, wie der Co-Working-Dienst **an die Plattform aus Projekt 1 angekoppelt** wird. Der Dienst wird in **zwei Betriebsmodi** ausgeliefert — es ist **dieselbe Codebasis**, der Unterschied ist reine Konfiguration:

- **Modus A – standalone:** eigenständig betreibbar (Dev/Mock-Auth), siehe [`API-und-Nutzungshandbuch.md`](API-und-Nutzungshandbuch.md).
- **Modus B – Projekt-1-angebunden:** dasselbe Image + `values.yaml`/CI + Produktiv-ENV für den Betrieb in der Plattform.

> **Statushinweis (ehrlich):** Eine *echte* Live-Anbindung an den Cluster ist nicht mehr möglich (die Partnergruppe hat sich aufgelöst, es gibt keinen erreichbaren Cluster). Die hier beschriebenen Artefakte sind **spec-konform vorbereitet** — „unser Teil ist so gebaut, dass er sich nach dem Onboarding anschließen ließe". Lokal ist beides voll lauffähig und testbar (Abschnitt 7).
>
> **Hinweis zu dieser öffentlichen Kopie:** Der unten beschriebene Package-Workflow (`.github/workflows/package.yml`, Image-Upload nach GHCR) existiert nur im internen Team-Repository. Hier läuft ausschließlich die CI mit Build, Lint und Tests.

---

## 1. Wie die Plattform funktioniert (Kurzmodell)

- **Kein** Service ist direkt aus dem Internet oder von außerhalb des Clusters erreichbar. Jede Interaktion läuft über das zentrale **API-Gateway (Traefik)** unter `api.localhost`, das anhand des **Pfades** an den Service routet.
- Deployment ist **nicht manuell**: eine CI-Pipeline baut ein Docker-Image und lädt es als **Package** in die **GitHub Container Registry (GHCR)**. **ArgoCD** synchronisiert das Image anhand der `values.yaml` in den **Kubernetes-Cluster**.
- Architektur-Trennung: **synchrone** Anfragen → klassischer Microservice; **asynchrone/langlaufende** Hintergrundprozesse → Dagu-Workflow-Engine.

## 2. Einordnung unseres Dienstes

- **Synchroner Microservice (Fall A):** Echtzeit-Kollaboration mit sofortiger Antwort — kein langlaufender Hintergrundprozess im Kernpfad, also **kein Dagu** nötig. (Die DSGVO-/Aufbewahrungs-Jobs sind separate CLI-Skripte/Cronjobs, siehe `db/retention.ts`.)
- **Vorbehalt Echtzeit/stateful:** Der Dienst hält WebSocket-Verbindungen (Yjs-Sync). Über Traefik funktioniert der **WS-Upgrade** grundsätzlich; bei mehreren Replicas empfiehlt sich **Session-Affinity (Sticky)**. Der Mehr-Instanz-Betrieb wird bereits durch **Redis-Pub/Sub** getragen (Broadcasts über Instanzgrenzen hinweg).

## 3. Was wir bereitstellen

| Artefakt | Zweck |
|---|---|
| `Dockerfile` | Multi-Stage-Build → schlankes Produktions-Image (`EXPOSE 3000`, `npm start`) |
| `docker-compose.yml` | lokaler Start (App + PostgreSQL + Redis) und Build-Grundlage |
| `.github/workflows/package.yml` | CI: Image bauen + nach **GHCR** pushen bei Merge auf `main` |
| `values.yaml` | K8s-/ArgoCD-Konfig (App-Name, Image, Port, Pfad, ENV) |
| `test/mock-auth-service.ts` | **gemockte Auth** (Token → User-ID), wie im Onboarding vorgesehen |

## 4. Authentifizierung (gemockt)

Laut Onboarding wird die Auth **gemockt**. Unser Dienst validiert einen **Bearer-Token** gegen `AUTH_SERVICE_URL`; die Nutzeridentität stammt ausschließlich aus der Antwort.

- **Vertrag** (bewusst wie der echte erwartet): `POST <url>` mit `{ "token": "<t>" }` **oder** Header `Authorization: Bearer <t>` → `200 { userId, name }` bzw. `401`.
- Der Mock (`test/mock-auth-service.ts`, `npm run mock:auth`) liefert genau das. Seine **User-IDs entsprechen den Seed-Nutzern** (`db/seed-roles.sql`), sodass dieselben Test-Sessions in **Dev- und Mock-Modus** greifen (Token `alice` → User `alice`).
- **Produktiv-Pflicht (Fail-fast in `src/app.ts`):** bei `NODE_ENV=production` müssen **`AUTH_SERVICE_URL`** und **`CORS_ORIGIN`** gesetzt sein, sonst startet der Server bewusst nicht. „Auth gemockt" heißt hier also: `AUTH_SERVICE_URL` zeigt auf den Mock — **nicht leer lassen**.

## 5. Konfiguration (`values.yaml` + ENV)

Die gesamte Laufzeit-Konfiguration läuft über Umgebungsvariablen, gebündelt in [`../values.yaml`](../values.yaml):

- `app.name` / `fullnameOverride`: `coworking-api` · `service.port`: `3000` · `ingress.enabled: false` (die Plattform routet zentral) · `ingress.path`: `/coworking`.
- `image.repository`: das GHCR-Package aus der CI (ohne Tag), `tag: latest` fürs erste Deployment (danach übernimmt ArgoCD).
- `env`: `NODE_ENV=production`, `CORS_ORIGIN`, `AUTH_SERVICE_URL` (Mock) sowie `DB_*`/`REDIS_*` einer **eigenen Instanz** (die Datenbank liegt zwar auf dem THM-Server, ist aber eine separate Instanz nur für diesen Dienst). `DB_PASSWORD` produktiv als K8s-Secret.
- Hinweis Dateiname: das Onboarding nennt `docker-compose.yaml`; unser `docker-compose.yml` wird von `docker compose` gleichwertig erkannt (bei Bedarf trivial umbenennbar/kopierbar).

## 6. Schritt für Schritt anbinden

1. **Image bauen:** PR auf `main` mergen → die CI (`package.yml`) baut das Image und pusht es nach **GHCR** (erscheint unter GitHub → Packages).
2. **`values.yaml` ausfüllen:** Platzhalter `<…>` durch die Plattform-Werte ersetzen (CORS-Origin, DB-/Redis-Host, Mock-Auth-URL).
3. **Melden:** dem Plattform-Team das Package + `values.yaml` zur Eintragung geben (ArgoCD-Registrierung).
4. **Sync:** ArgoCD zieht das Image in den Cluster; Traefik routet Anfragen unter `/coworking` an den Dienst.

## 7. Lokal „Plattform-Modus" testen (nächstmöglicher Beleg)

Ohne erreichbaren Cluster ist das der belastbarste Nachweis, dass der Anbindungspfad trägt:

```bash
# Version A (unverändert):
docker compose up                     # oder: npm run dev

# Version B lokal simuliert (Prod-Modus + gemockte Auth):
npm run mock:auth                      # Mock-Auth auf :4000
# in der App-Umgebung setzen:
#   NODE_ENV=production
#   AUTH_SERVICE_URL=http://localhost:4000/validate
#   CORS_ORIGIN=http://localhost:8085
psql ... -f db/seed-roles.sql          # feste Test-Sessions/Rollen
# → REST/WS mit Bearer-Token 'alice' etc. ansprechen (User-IDs == Seed)

docker build -t coworking-api .        # verifiziert das Produktions-Image
```

Die `values.yaml` und der CI-Workflow sind für den lokalen Betrieb **inert** — sie beeinflussen `docker compose up` / `npm run dev` nicht.
