-- Punkt 3: Nachlesbarer Change-Feed — dauerhaftes Gegenstück zu den flüchtigen
-- change_awareness/semantic_conflict-WS-Events (analog zu notifications für Kommentar-Events).
-- Hält die Schicht-2-Änderungsereignisse fest, damit "was ist passiert, während ich weg war"
-- nachladbar ist (nicht nur der grobe since-last-visit-Zähler).
CREATE TABLE IF NOT EXISTS change_log (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id   UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    who_user_id  VARCHAR(255) NOT NULL,                 -- ChangeRecord.who.userId
    who_name     VARCHAR(255),                          -- ChangeRecord.who.name
    what         VARCHAR(16)  NOT NULL,                 -- insert | delete | format
    where_index  INTEGER      NOT NULL,                 -- ChangeRecord.where.index
    where_length INTEGER      NOT NULL,                 -- ChangeRecord.where.length
    severity     VARCHAR(16),                           -- NULL = Feed (change_awareness); info|warning = semantic_conflict
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()    -- ChangeRecord.when
);

-- Deckt den häufigsten Zugriff ab: "neueste Änderungen dieser Session" / "seit Zeitpunkt X".
CREATE INDEX IF NOT EXISTS idx_change_log_session_time ON change_log(session_id, created_at DESC);
