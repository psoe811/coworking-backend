import { db } from '../../config/db';

export async function createReview(
    sessionId: string,
    requesterId: string,
    versionId?: string,
) {
    const result = await db.query(
        `
            INSERT INTO reviews (session_id, requester_id, status, feedback, version_id)
            VALUES ($1, $2, 'offen', NULL, $3)
                RETURNING id, session_id, requester_id, reviewer_id, status, feedback, version_id, created_at
        `,
        [sessionId, requesterId, versionId ?? null]
    );

    return result.rows[0];
}

// Übergang offen → in_review: Reviewer "beansprucht" das Review.
// Schlägt fehl (gibt null zurück) wenn das Review nicht (mehr) im Status offen ist.
export async function claimReview(reviewId: string, reviewerId: string) {
    const result = await db.query(
        `UPDATE reviews
         SET status      = 'in_review',
             reviewer_id = $1
         WHERE id = $2
           AND status = 'offen'
         RETURNING id, session_id, requester_id, reviewer_id, status, feedback, version_id, created_at`,
        [reviewerId, reviewId]
    );

    return result.rows[0] ?? null;
}

export async function addFeedback(
    reviewId: string,
    reviewerId: string,
    feedback: string
) {
    const result = await db.query(
        `UPDATE reviews
         SET status      = 'abgeschlossen',
             reviewer_id = $1,
             feedback    = $2
         WHERE id = $3
           AND status != 'abgeschlossen'
         RETURNING id, session_id, requester_id, reviewer_id, status, feedback, version_id, created_at`,
        [reviewerId, feedback.trim(), reviewId]
    );

    return result.rows[0] ?? null;
}

export async function getReview(reviewId: string) {
    const result = await db.query(
        `
            SELECT id, session_id, requester_id, reviewer_id, status, feedback, version_id, created_at
            FROM reviews
            WHERE id = $1
        `,
        [reviewId]
    );

    return result.rows[0] ?? null;
}
