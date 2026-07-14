# Integrationsleitfaden — Anbindung an Projekt 1

> **Status:** in Arbeit. Die konkreten Abschnitte werden ergänzt, sobald die Architektur-Informationen von Projekt 1 vorliegen. Das Grundgerüst und der bereits vorhandene Anbindungspfad stehen unten.

Dieses Dokument beschreibt, wie der Co-Working-Dienst **an die Plattform aus Projekt 1 angekoppelt** wird. Der Dienst wird in **zwei Varianten** abgegeben:

- **Version A – standalone:** eigenständig betreibbar, siehe [`API-und-Nutzungshandbuch.md`](API-und-Nutzungshandbuch.md).
- **Version B – Projekt-1-angebunden:** dieselbe Codebasis, konfiguriert für den Betrieb innerhalb der Projekt-1-Architektur.

---

## Bereits vorhandener Anbindungspfad

Der Dienst ist von Grund auf für die Anbindung ausgelegt (keine eigene Nutzerverwaltung):

- **Authentifizierung** erfolgt über einen **Bearer-Token**, den der Dienst zur Prüfung an `AUTH_SERVICE_URL` weiterleitet. Ist die Variable gesetzt, gilt der Produktivmodus; die Nutzeridentität stammt ausschließlich aus dem Token.
- Die **Auth-Middleware (M12)** ist als Adapter umgesetzt und erkennt unterschiedliche Token-Feldnamen.
- Alle Schnittstellen sind sprachneutral (REST + WebSocket, RFC 6455), sodass Projekt 1 ohne Anpassung der Kernarchitektur andocken kann.

Version B ist damit voraussichtlich **Konfiguration + etwas Glue**, kein Fork.

---

## Zu ergänzen (sobald Projekt-1-Infos vorliegen)

1. **Authentifizierung / CAS:** wie Projekt 1 Tokens ausstellt und validiert; Request-/Response-Form des `AUTH_SERVICE_URL`-Endpunkts; Format der Nutzer-ID.
2. **Gateway / Routing:** API-Gateway, Pfad-Präfixe, Service-Registrierung, erwartete Basis-URL.
3. **Deployment:** wie Services in der Plattform verpackt/gestartet werden (Docker/K8s, ENV-Konventionen).
4. **Schnittstellen-Vorgaben:** CORS-Origins, Namens-/Port-Konventionen, ggf. ein Interface-Dokument von Projekt 1.
5. **Frontends:** ob die M10/M11-Clients in die Plattform eingebettet werden oder es beim Backend + Protokoll bleibt.

---

## Anbindungsschritte (Platzhalter)

_Konkrete Schritt-für-Schritt-Anleitung folgt hier, sobald die Punkte 1–5 geklärt sind:_ ENV-Belegung für den Produktivbetrieb, Registrierung am Gateway, Token-Fluss, Deployment und ein Smoke-Test der Anbindung.
