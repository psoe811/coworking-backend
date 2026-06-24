-- Migration 008: version_id Spalte in reviews Tabelle
-- Reviews können optional an eine bestimmte History-Version gebunden werden (M9 Abnahmekriterium #4).
-- ON DELETE SET NULL: wenn eine History-Version gelöscht wird, bleibt die Review erhalten.
ALTER TABLE reviews ADD COLUMN version_id UUID REFERENCES history(id) ON DELETE SET NULL;
