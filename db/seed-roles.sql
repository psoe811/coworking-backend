-- Seed: feste Rollen-Test-Session mit STABILER UUID + die 4 Standard-Nutzer.
-- Zweck: nach einer frischen DB (docker compose down -v) einmal einspielen → die
-- Test-Links bleiben IMMER gleich (Session-ID ist hier fix statt zufällig).
-- Idempotent: beliebig oft ausführbar (ON CONFLICT), überschreibt nur die Rollen.

INSERT INTO sessions (id, name, created_by)
VALUES ('11111111-1111-1111-1111-111111111111', 'M11-Rollen-Test (Seed)', 'alice')
ON CONFLICT (id) DO NOTHING;

INSERT INTO session_members (session_id, user_id, role) VALUES
  ('11111111-1111-1111-1111-111111111111', 'alice', 'owner'),
  ('11111111-1111-1111-1111-111111111111', 'bob',   'member'),
  ('11111111-1111-1111-1111-111111111111', 'carol', 'commentator'),
  ('11111111-1111-1111-1111-111111111111', 'dave',  'spectator')
ON CONFLICT (session_id, user_id) DO UPDATE SET role = EXCLUDED.role;
