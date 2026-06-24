-- Aufräumen + kleiner Performance-Index.
-- (A) history.diff war seit jeher ungenutzt: der Diff wird on-the-fly aus `content` berechnet
--     (history.service computeLcsDiff). Tote Spalte entfernen.
ALTER TABLE history DROP COLUMN IF EXISTS diff;

-- (B) review_assignees-PK ist (review_id, user_id) → Lookups "welche Reviews bin ICH angefragt"
--     (Filter nur user_id) sind nicht indexgestützt. Eigener Index dafür.
CREATE INDEX IF NOT EXISTS idx_review_assignees_user ON review_assignees (user_id);
