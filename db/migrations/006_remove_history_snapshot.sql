-- Entfernt die nie genutzte snapshot-Spalte aus der history-Tabelle.
-- content_snapshot in der documents-Tabelle und Redis-Snapshots sind davon nicht betroffen.
ALTER TABLE history DROP COLUMN IF EXISTS snapshot;
