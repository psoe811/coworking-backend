-- Seed: feste Test-Sessions mit STABILEN UUIDs + vorgefertigte Nutzer.
-- Zweck: nach einer frischen DB (docker compose down -v) einmal einspielen → die
-- Test-Links bleiben IMMER gleich (Session-IDs sind hier fix statt zufällig).
-- Idempotent: beliebig oft ausführbar (ON CONFLICT), überschreibt nur die Rollen.
--
-- GETRENNT PRO TOOL, damit sich M10- und M11-Daten (Verlauf, Kommentare, Chat,
-- Reviews, Draft = rein session_id-basiert) NICHT vermischen:
--   ID beginnt mit 10… = M10 (Playground, ?user=) · 11… = M11 (Modeling, ?devUser=)
--   Wiederhol-Ziffer = Session-Nr (1 Rollen-Test · 2 Team A · 3 Team B)
-- Jede Komposition gibt es als M10- UND M11-Zwilling mit IDENTISCHEN Nutzern/Rollen.
-- Namen sind case-sensitive (?devUser=Peis ≠ peis) — genau so öffnen.

-- ── Sessions anlegen (created_by = jeweiliger owner) ───────────────────────
INSERT INTO sessions (id, name, created_by) VALUES
  ('10111111-1111-1111-1111-111111111111', 'M10 · Rollen-Test', 'alice'),
  ('11111111-1111-1111-1111-111111111111', 'M11 · Rollen-Test', 'alice'),
  ('10222222-2222-2222-2222-222222222222', 'M10 · Team A',      'Peis'),
  ('11222222-2222-2222-2222-222222222222', 'M11 · Team A',      'Peis'),
  ('10333333-3333-3333-3333-333333333333', 'M10 · Team B',      'Kunz'),
  ('11333333-3333-3333-3333-333333333333', 'M11 · Team B',      'Kunz')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

-- ── Session 1 — Rollen-Test (4 Nutzer): alice owner, bob member, carol comm, dave spec
INSERT INTO session_members (session_id, user_id, role) VALUES
  ('10111111-1111-1111-1111-111111111111', 'alice', 'owner'),
  ('10111111-1111-1111-1111-111111111111', 'bob',   'member'),
  ('10111111-1111-1111-1111-111111111111', 'carol', 'commentator'),
  ('10111111-1111-1111-1111-111111111111', 'dave',  'spectator'),
  ('11111111-1111-1111-1111-111111111111', 'alice', 'owner'),
  ('11111111-1111-1111-1111-111111111111', 'bob',   'member'),
  ('11111111-1111-1111-1111-111111111111', 'carol', 'commentator'),
  ('11111111-1111-1111-1111-111111111111', 'dave',  'spectator')
ON CONFLICT (session_id, user_id) DO UPDATE SET role = EXCLUDED.role;

-- ── Session 2 — Team A (7 Nutzer): Peis owner + 4 member + Daniel spec + Eric comm
INSERT INTO session_members (session_id, user_id, role) VALUES
  ('10222222-2222-2222-2222-222222222222', 'Peis',    'owner'),
  ('10222222-2222-2222-2222-222222222222', 'Alex',    'member'),
  ('10222222-2222-2222-2222-222222222222', 'Silas',   'member'),
  ('10222222-2222-2222-2222-222222222222', 'Egemen',  'member'),
  ('10222222-2222-2222-2222-222222222222', 'Michael', 'member'),
  ('10222222-2222-2222-2222-222222222222', 'Daniel',  'spectator'),
  ('10222222-2222-2222-2222-222222222222', 'Eric',    'commentator'),
  ('11222222-2222-2222-2222-222222222222', 'Peis',    'owner'),
  ('11222222-2222-2222-2222-222222222222', 'Alex',    'member'),
  ('11222222-2222-2222-2222-222222222222', 'Silas',   'member'),
  ('11222222-2222-2222-2222-222222222222', 'Egemen',  'member'),
  ('11222222-2222-2222-2222-222222222222', 'Michael', 'member'),
  ('11222222-2222-2222-2222-222222222222', 'Daniel',  'spectator'),
  ('11222222-2222-2222-2222-222222222222', 'Eric',    'commentator')
ON CONFLICT (session_id, user_id) DO UPDATE SET role = EXCLUDED.role;

-- ── Session 3 — Team B (9 Nutzer): Kunz owner + Peis/5 member + Siepermann + Daniel spec + Eric comm
INSERT INTO session_members (session_id, user_id, role) VALUES
  ('10333333-3333-3333-3333-333333333333', 'Kunz',       'owner'),
  ('10333333-3333-3333-3333-333333333333', 'Peis',       'member'),
  ('10333333-3333-3333-3333-333333333333', 'Alex',       'member'),
  ('10333333-3333-3333-3333-333333333333', 'Silas',      'member'),
  ('10333333-3333-3333-3333-333333333333', 'Egemen',     'member'),
  ('10333333-3333-3333-3333-333333333333', 'Michael',    'member'),
  ('10333333-3333-3333-3333-333333333333', 'Siepermann', 'member'),
  ('10333333-3333-3333-3333-333333333333', 'Daniel',     'spectator'),
  ('10333333-3333-3333-3333-333333333333', 'Eric',       'commentator'),
  ('11333333-3333-3333-3333-333333333333', 'Kunz',       'owner'),
  ('11333333-3333-3333-3333-333333333333', 'Peis',       'member'),
  ('11333333-3333-3333-3333-333333333333', 'Alex',       'member'),
  ('11333333-3333-3333-3333-333333333333', 'Silas',      'member'),
  ('11333333-3333-3333-3333-333333333333', 'Egemen',     'member'),
  ('11333333-3333-3333-3333-333333333333', 'Michael',    'member'),
  ('11333333-3333-3333-3333-333333333333', 'Siepermann', 'member'),
  ('11333333-3333-3333-3333-333333333333', 'Daniel',     'spectator'),
  ('11333333-3333-3333-3333-333333333333', 'Eric',       'commentator')
ON CONFLICT (session_id, user_id) DO UPDATE SET role = EXCLUDED.role;
