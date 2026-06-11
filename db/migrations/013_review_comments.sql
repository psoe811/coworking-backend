-- M23: Kommentare können zu einem Review gehören
ALTER TABLE comments ADD COLUMN IF NOT EXISTS review_id UUID REFERENCES reviews(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_comments_review ON comments(review_id);