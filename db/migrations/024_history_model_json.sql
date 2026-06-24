-- Modell-Versionierung — eine gespeicherte Version hält künftig Text UND Modell.
-- Kompaktes JSON (toPlainModel: {nodes, edges}), NICHT das CRDT-Binary → klein.
-- NULL = reine Textversion (Altbestand + Sessions ohne Diagramm).
ALTER TABLE history ADD COLUMN IF NOT EXISTS model_json JSONB;
