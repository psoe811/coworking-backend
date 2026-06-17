-- Kommentar-Sichtbarkeit: Team-interne Kommentare vor reviewer/viewer verbergen.
-- 'internal' = nur owner/member (das Team) sehen es · 'shared' = auch reviewer/viewer.
-- Default 'internal' (konservativ): Bestandskommentare gelten als team-intern, der Dozent
-- (reviewer) sieht sie also nicht — genau das gewünschte Verhalten bei der Abgabe.
ALTER TABLE comments
  ADD COLUMN IF NOT EXISTS visibility VARCHAR(16) NOT NULL DEFAULT 'internal'
  CHECK (visibility IN ('internal', 'shared'));
