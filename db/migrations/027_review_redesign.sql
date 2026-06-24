-- Peer-Review-Umbau: mehrere Reviewer + gezielte/offene Anfrage.
-- audience: an alle (jeder owner/member) oder gezielt an ausgewählte Mitglieder.
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS audience VARCHAR(10) NOT NULL DEFAULT 'all'
    CHECK (audience IN ('all', 'selected'));

-- Gezielt angefragte Reviewer (nur bei audience='selected').
CREATE TABLE IF NOT EXISTS review_assignees (
    review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
    user_id   VARCHAR(255) NOT NULL,
    PRIMARY KEY (review_id, user_id)
);

-- Je Reviewer ein eigenes Feedback (ersetzt reviews.reviewer_id + reviews.feedback).
CREATE TABLE IF NOT EXISTS review_feedback (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    review_id  UUID NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
    author_id  VARCHAR(255) NOT NULL,
    feedback   TEXT NOT NULL,
    verdict    VARCHAR(20) CHECK (verdict IS NULL OR verdict IN ('approved', 'changes_requested', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (review_id, author_id)
);
CREATE INDEX IF NOT EXISTS idx_review_feedback_review ON review_feedback (review_id);

-- Bestehende Einzel-Feedbacks in die neue Tabelle übernehmen (Backfill), dann die alten Spalten entfernen.
INSERT INTO review_feedback (review_id, author_id, feedback)
    SELECT id, reviewer_id, feedback FROM reviews
    WHERE reviewer_id IS NOT NULL AND feedback IS NOT NULL AND feedback <> ''
ON CONFLICT (review_id, author_id) DO NOTHING;

ALTER TABLE reviews DROP COLUMN IF EXISTS reviewer_id;
ALTER TABLE reviews DROP COLUMN IF EXISTS feedback;
