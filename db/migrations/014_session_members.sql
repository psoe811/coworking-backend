-- N1: Mitgliedschaftsmodell — Zugriffskontrolle für Sessions
CREATE TABLE IF NOT EXISTS session_members (
    session_id UUID         NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    user_id    VARCHAR(255) NOT NULL,
    role       VARCHAR(20)  NOT NULL DEFAULT 'member',
    added_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    PRIMARY KEY (session_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_session_members_user ON session_members(user_id);

-- Backfill: bestehende Sessions → Ersteller wird Owner, damit Altdaten zugreifbar bleiben
INSERT INTO session_members (session_id, user_id, role)
SELECT id, created_by, 'owner' FROM sessions
ON CONFLICT DO NOTHING;
