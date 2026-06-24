-- Privates Arbeitsmodell (Entwurf): genau eine Zeile je (Session, Nutzer), Upsert.
-- Kompaktes JSON (toPlainModel), kein CRDT-Binary → klein.
CREATE TABLE IF NOT EXISTS session_drafts (
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    user_id    VARCHAR(255) NOT NULL,
    content    TEXT NOT NULL DEFAULT '',
    model_json JSONB,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (session_id, user_id)
);
