-- A3: „why"-Verknüpfung — eine Änderung/einen Konflikt optional mit einer Begründungsquelle
-- (Kommentar M18 / Review M23) verknüpfen. Die 6. Awareness-Frage (Tam & Greenberg) ist
-- nicht automatisch ableitbar und wird hier menschlich ergänzt.
ALTER TABLE change_log ADD COLUMN IF NOT EXISTS why_kind VARCHAR(16);  -- 'comment' | 'review'
ALTER TABLE change_log ADD COLUMN IF NOT EXISTS why_ref  UUID;
