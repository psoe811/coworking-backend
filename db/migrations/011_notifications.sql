-- M17: Dauerhafte Benachrichtigungen ("Briefkasten") für asynchrone Awareness.
-- Anders als die Live-WebSocket-Events erreichen diese auch ABWESENDE Nutzer:
-- sie bleiben gespeichert, bis der Empfänger sie beim nächsten Login liest.
CREATE TABLE IF NOT EXISTS notifications (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    user_id     VARCHAR(255) NOT NULL,                              -- Empfänger (aus dem Auth-Token, M12)
    session_id  UUID REFERENCES sessions (id) ON DELETE CASCADE,    -- Kontext-Session
    type        VARCHAR(50) NOT NULL,                               -- new_comment | comment_reply | review_requested | review_claimed | review_feedback | mention
    ref_id      UUID,                                               -- Bezug (Kommentar-/Review-ID)
    read_at     TIMESTAMPTZ,                                        -- NULL = ungelesen
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Deckt den häufigsten Zugriff ab: "ungelesene Benachrichtigungen eines Nutzers".
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, read_at);
