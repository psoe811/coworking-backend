-- Performance-Indizes auf session_id Fremdschlüsseln
-- PostgreSQL indexiert Fremdschlüssel nicht automatisch.
-- Ohne diese Indizes: Full-Table-Scan bei jeder session_id-Abfrage.
-- Mit diesen Indizes: konstante Antwortzeiten unabhängig von der Datenmenge.

CREATE INDEX IF NOT EXISTS idx_history_session_id  ON history(session_id);
CREATE INDEX IF NOT EXISTS idx_comments_session_id ON comments(session_id);
CREATE INDEX IF NOT EXISTS idx_reviews_session_id  ON reviews(session_id);
CREATE INDEX IF NOT EXISTS idx_documents_session_id ON documents(session_id);

-- Zusätzlich: version_number in history häufig für Sortierung und Diff-Abfragen genutzt
CREATE INDEX IF NOT EXISTS idx_history_version ON history(session_id, version_number);
