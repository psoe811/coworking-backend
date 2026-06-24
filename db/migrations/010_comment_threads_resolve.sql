-- M18-Kern: Kommentar-Threads (Antworten) + Auflösen ("erledigt").
-- parent_id: NULL = Wurzelkommentar, gesetzt = Antwort (genau eine Ebene, vom Code erzwungen).
-- ON DELETE CASCADE: wird ein Wurzelkommentar gelöscht, verschwinden auch seine Antworten.
ALTER TABLE comments ADD COLUMN IF NOT EXISTS parent_id   UUID REFERENCES comments(id) ON DELETE CASCADE;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS resolved_by VARCHAR(255);

-- Index für das Laden von Threads (Antworten je Session) und den ?resolved=false-Filter.
CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(session_id, parent_id);
