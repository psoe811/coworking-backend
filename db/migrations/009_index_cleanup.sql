-- Migration 009: Index-Bereinigung (reine Performance, keine Verhaltensänderung)

-- Punkt 1 — Doppelten Index auf documents(session_id) entfernen.
-- Migration 004 hat bereits UNIQUE (session_id) gesetzt; ein UNIQUE-Constraint
-- erzeugt automatisch einen Index (documents_session_id_unique), der alle Lookups
-- und FK-Prüfungen bedient. idx_documents_session_id aus Migration 005 ist damit
-- redundant: er kostet nur Speicher und bremst jeden documents-Write (Debounce/Shutdown).
DROP INDEX IF EXISTS idx_documents_session_id;

-- Punkt 2 — Fehlenden Index auf reviews(version_id) ergänzen.
-- version_id ist ein Fremdschlüssel (Migration 008, REFERENCES history(id) ON DELETE SET NULL).
-- PostgreSQL indexiert FK-Spalten NICHT automatisch. Da pruneAutoVersions regelmäßig
-- history-Zeilen löscht, muss PG ohne diesen Index reviews per Seq-Scan durchsuchen,
-- um die ON-DELETE-SET-NULL-Aktion auszuführen. Der Index beschleunigt das (rein additiv).
CREATE INDEX IF NOT EXISTS idx_reviews_version_id ON reviews(version_id);
