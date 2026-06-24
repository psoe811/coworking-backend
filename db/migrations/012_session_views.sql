-- M17-Extra: "Seit deinem letzten Besuch".
-- Merkt sich pro Nutzer + Session den letzten Besuchszeitpunkt, um neue Aktivität
-- (Kommentare, Versionen, Reviews) seitdem zählen zu können.
CREATE TABLE IF NOT EXISTS session_views (
    user_id      VARCHAR(255) NOT NULL,
    session_id   UUID NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, session_id)
);
