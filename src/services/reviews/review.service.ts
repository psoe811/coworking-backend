import { db } from '../../config/db';

export async function sessionExists(sessionId: string): Promise<boolean> {
    const result = await db.query(
        'SELECT id FROM sessions WHERE id = $1',
        [sessionId]
    );

    return result.rows.length > 0;
}

export async function createReview(sessionId: string, reviewerId: string) {
    const result = await db.query(
        `
    INSERT INTO reviews (session_id, reviewer_id, status, feedback)
    VALUES ($1, $2, 'offen', NULL)
    RETURNING id, session_id, reviewer_id, status, feedback, created_at
    `,
        [sessionId, reviewerId]
    );

    return result.rows[0];
}

export async function addFeedback(reviewId: string, feedback: string) {
    const result = await db.query(
        `
    UPDATE reviews
    SET feedback = $1,
        status = 'abgeschlossen'
    WHERE id = $2
    RETURNING id, session_id, reviewer_id, status, feedback, created_at
    `,
        [feedback.trim(), reviewId]
    );

    return result.rows[0] ?? null;
}

export async function getReview(reviewId: string) {
    const result = await db.query(
        `
    SELECT id, session_id, reviewer_id, status, feedback, created_at
    FROM reviews
    WHERE id = $1
    `,
        [reviewId]
    );

    return result.rows[0] ?? null;
}