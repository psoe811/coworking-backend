-- H-Erweiterung — benannte Stände in zwei Eimern.
-- 'session'  = geteilter Verlauf (für alle Mitglieder sichtbar, max. 10 manuelle).
-- 'personal' = persönlicher Verlauf je Nutzer (nur eigener, max. 5 manuelle + 1 Auto-Slot).
-- 'auto'     = automatisch verwalteter Stand (Disconnect/Sicherung), zählt NICHT zum Limit.
-- Additiv: Altbestand wird als geteilter Verlauf markiert; vom System angelegte Stände sind 'auto'.

ALTER TABLE history ADD COLUMN IF NOT EXISTS name  TEXT;
ALTER TABLE history ADD COLUMN IF NOT EXISTS scope VARCHAR(16) NOT NULL DEFAULT 'session';
ALTER TABLE history ADD COLUMN IF NOT EXISTS kind  VARCHAR(16) NOT NULL DEFAULT 'manual';

-- Backfill: bestehende 'system'-Versionen sind automatische Stände.
UPDATE history SET kind = 'auto' WHERE author_id = 'system';

ALTER TABLE history ADD CONSTRAINT history_scope_chk CHECK (scope IN ('session', 'personal'));
ALTER TABLE history ADD CONSTRAINT history_kind_chk  CHECK (kind  IN ('manual', 'auto'));

-- Index für die Eimer-Zählung (Limit-Prüfung) und die scope-/autor-gefilterten Listen.
CREATE INDEX IF NOT EXISTS idx_history_bucket ON history (session_id, scope, author_id, kind);
