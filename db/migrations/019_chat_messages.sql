-- C5: Chat-Persistenz — bisher war der Session-Chat (WP3) rein flüchtig.
-- Diese Tabelle hält den Verlauf, damit er nachladbar ist (GET /api/sessions/:id/chat).
CREATE TABLE IF NOT EXISTS chat_messages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    session_id  UUID NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    user_id     VARCHAR(255) NOT NULL,
    content     TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_session_time ON chat_messages (session_id, created_at);
