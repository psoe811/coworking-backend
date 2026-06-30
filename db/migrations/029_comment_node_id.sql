-- Kommentare an Knoten anheften: optionale node_id verknüpft einen Kommentar
-- mit einem bestimmten Knoten im Diagramm (Canvas-Element-ID aus MaxGraph/Yjs).
ALTER TABLE comments ADD COLUMN IF NOT EXISTS node_id VARCHAR(255) NULL;
