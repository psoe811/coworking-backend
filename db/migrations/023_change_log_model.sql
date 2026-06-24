-- Schicht 2 fürs Modell — der persistente Change-Feed muss auch Modell-Positionen ablegen
-- (Knoten-/Kanten-/Feld-Referenz statt Text-Index). Additiv; bestehende Zeilen sind 'text'.
ALTER TABLE change_log ADD COLUMN IF NOT EXISTS target        VARCHAR(8) NOT NULL DEFAULT 'text'; -- 'text' | 'model'
ALTER TABLE change_log ADD COLUMN IF NOT EXISTS where_element VARCHAR(255);  -- elementId (Knoten)
ALTER TABLE change_log ADD COLUMN IF NOT EXISTS where_edge    VARCHAR(255);  -- edgeId (Kante)
ALTER TABLE change_log ADD COLUMN IF NOT EXISTS where_field   VARCHAR(255);  -- geändertes Feld (optional)

-- Bei Modell-Events gibt es keinen Text-Index → die Spalten dürfen NULL sein.
ALTER TABLE change_log ALTER COLUMN where_index  DROP NOT NULL;
ALTER TABLE change_log ALTER COLUMN where_length DROP NOT NULL;
