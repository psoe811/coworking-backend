-- Jede Session hat genau ein Dokument (1:1).
-- Der UNIQUE-Constraint ermöglicht ON CONFLICT (session_id) DO UPDATE in writeState,
-- sodass ein fehlendes documents-Row nie zu stillem Datenverlust führt.
ALTER TABLE documents ADD CONSTRAINT documents_session_id_unique UNIQUE (session_id);
