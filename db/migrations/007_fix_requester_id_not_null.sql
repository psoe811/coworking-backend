-- requester_id in der reviews-Tabelle auf NOT NULL setzen.
-- Im Code wird requester_id bei jedem INSERT immer gesetzt — die DB-Constraint fehlte bisher.
-- Schlägt fehl wenn es bestehende Zeilen mit NULL gibt (wäre ein Datenfehler).
ALTER TABLE reviews ALTER COLUMN requester_id SET NOT NULL;
