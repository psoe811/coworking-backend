-- H7 — Aufgaben-/Zuständigkeits-Ebene je Session (Feinkoordination, Arbeitsteilung).
-- Leichte To-do-Liste: Titel, optionale Beschreibung, Zuweisung, Status.
-- ON DELETE CASCADE räumt Aufgaben beim Session-Löschen automatisch ab.
CREATE TABLE IF NOT EXISTS session_tasks (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    session_id       UUID NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    title            TEXT NOT NULL,
    description      TEXT,
    assignee_user_id VARCHAR(255),
    status           VARCHAR(20) NOT NULL DEFAULT 'open'
                     CHECK (status IN ('open', 'in_progress', 'done')),
    created_by       VARCHAR(255) NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_session_tasks_session ON session_tasks (session_id);
