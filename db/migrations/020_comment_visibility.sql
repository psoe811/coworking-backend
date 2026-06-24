-- Globaler Schalter pro Session: Team-Kommentare bei der Abgabe vor reviewer/viewer verbergen.
-- false (Default) = alle Mitglieder sehen die Kommentare wie bisher.
-- true            = reviewer/viewer (z. B. der Dozent) sehen die Team-Kommentare NICHT mehr;
--                   owner/member (das Team) sehen weiterhin alles.
ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS comments_hidden_for_reviewers BOOLEAN NOT NULL DEFAULT false;
