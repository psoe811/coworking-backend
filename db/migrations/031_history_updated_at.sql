-- Ermöglicht ein echtes In-Place-Update eines gespeicherten Stands (PATCH /history/:versionId
-- mit content/model_json) statt des bisherigen Delete+Recreate-Workarounds im Frontend.
-- Additiv mit Default, kein Backfill nötig.
ALTER TABLE history ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
