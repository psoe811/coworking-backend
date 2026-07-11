#!/usr/bin/env bash
# Legt die feste Rollen-Test-Session (stabile UUID) + die 4 Nutzer an — idempotent.
# Nach einer frischen DB (docker compose down -v) EINMAL ausführen; danach sind die
# 4 Test-Links unten immer gleich und direkt kopierbar.
#
#   ./scripts/seed-roles.sh
#
# Voraussetzung: Container laufen (docker compose up -d) und – für echte Rollen –
# der Enforcer ist an (cp docker-compose.override.yml.example docker-compose.override.yml).
set -euo pipefail
cd "$(dirname "$0")/.."

SID='11111111-1111-1111-1111-111111111111'

docker compose exec -T postgres psql -U postgres -d projekt5 -q < db/seed-roles.sql

echo
echo "=================================================================="
echo "  FESTE Rollen-Test-Links (immer gleich) — kopieren + öffnen:"
echo "=================================================================="
for ur in alice:owner bob:member carol:commentator dave:spectator; do
  printf 'http://localhost:8085/#/modeling?session=%s&devUser=%s&autoconnect=1   (%s)\n' "$SID" "${ur%%:*}" "${ur##*:}"
done
