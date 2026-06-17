-- Punkt 2: Persistente Autorschaft — Brücke Yjs-ClientID → echter Nutzer.
-- Yjs identifiziert Beiträge nur über (pro Verbindung zufällige, wechselnde) ClientIDs.
-- Diese Tabelle hält die Zuordnung ClientID → Nutzer dauerhaft fest, damit
-- "wer schrieb welche Stelle" auch nach Reconnects/Logout beantwortbar bleibt.
-- (014 ist für N1/session_members des Sicherheits-Tracks reserviert.)
CREATE TABLE IF NOT EXISTS session_participants (
    session_id   UUID         NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    client_id    BIGINT       NOT NULL,                 -- Yjs-ClientID (uint32 → BIGINT)
    user_id      VARCHAR(255) NOT NULL,
    name         VARCHAR(255),
    color        VARCHAR(16),
    last_seen_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    PRIMARY KEY (session_id, client_id)
);

-- Für "alle ClientIDs eines Nutzers in dieser Session".
CREATE INDEX IF NOT EXISTS idx_participants_user ON session_participants(session_id, user_id);
