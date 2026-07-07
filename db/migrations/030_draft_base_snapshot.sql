-- Merkt sich, auf welchem gemeinsamen Stand ein privater Entwurf zuletzt basiert (beim Wechsel
-- nach Privat bzw. bei "Gemeinsamen Stand übernehmen" gesetzt). Grundlage für:
--  1) echtes Merge beim Veröffentlichen (nur wirklich verändertes wird geschrieben, nicht der
--     komplette mitgeschleppte Altbestand),
--  2) die Prüfung, ob der Entwurf noch aktuell ist, bevor veröffentlicht werden darf.
ALTER TABLE session_drafts ADD COLUMN IF NOT EXISTS base_snapshot JSONB;
