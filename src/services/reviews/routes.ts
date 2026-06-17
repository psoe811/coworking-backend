import { Router, Request, Response, NextFunction } from 'express';
import { addFeedback, claimReview, createReview, getReview } from './review.service';
import { broadcastToSession } from '../websocket/controller';
import { notifyReviewClaimed, notifyReviewCreated, notifyReviewFeedback } from '../notifications/notification.service';
import { UUID_REGEX } from '../../utils/validation';
import { db } from '../../config/db';
import { checkSessionMembership, canGiveFeedback, getSessionRole } from '../../middleware/authorization';

export const reviewRoutes = Router();

reviewRoutes.post('/reviews', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { sessionId, versionId } = req.body;
        const requesterId = req.user!.id;

        if (!sessionId || typeof sessionId !== 'string' || !UUID_REGEX.test(sessionId)) {
            res.status(400).json({ error: { message: 'sessionId muss eine gültige UUID sein', status: 400 } });
            return;
        }

        // versionId ist optional — wenn angegeben muss es eine gültige UUID sein
        if (versionId !== undefined && versionId !== null && versionId !== '') {
            if (typeof versionId !== 'string' || !UUID_REGEX.test(versionId)) {
                res.status(400).json({ error: { message: 'versionId muss eine gültige UUID sein (oder leer lassen)', status: 400 } });
                return;
            }
        }

        if (!canGiveFeedback(await getSessionRole(requesterId, sessionId))) {
            res.status(403).json({ error: { message: 'Keine Berechtigung (Rolle) für diese Aktion', status: 403 } });
            return;
        }

        const resolvedVersionId = (versionId && versionId !== '') ? versionId : undefined;
        const review = await createReview(sessionId, requesterId, resolvedVersionId);
        broadcastToSession(sessionId, { type: 'review.created', payload: review });
        void notifyReviewCreated(review);
        res.status(201).json(review);
    } catch (err) {
        // PostgreSQL FK-Violation (23503): Session existiert nicht
        if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === '23503') {
            res.status(404).json({ error: { message: 'Session nicht gefunden', status: 404 } });
            return;
        }
        next(err);
    }
});

reviewRoutes.post('/reviews/:id/feedback', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
        const { feedback } = req.body;
        const reviewerId = req.user!.id;

        if (!feedback || typeof feedback !== 'string' || feedback.trim().length === 0) {
            res.status(400).json({ error: { message: 'feedback ist erforderlich', status: 400 } });
            return;
        }

        const feedbackLookup = await db.query('SELECT session_id FROM reviews WHERE id = $1', [id]);
        if (feedbackLookup.rows.length === 0) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }
        if (!canGiveFeedback(await getSessionRole(reviewerId, feedbackLookup.rows[0].session_id))) {
            res.status(403).json({ error: { message: 'Keine Berechtigung (Rolle) für diese Aktion', status: 403 } });
            return;
        }

        const review = await addFeedback(id, reviewerId, feedback);

        if (!review) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }

        broadcastToSession(review.session_id, { type: 'review.feedback_added', payload: review });
        void notifyReviewFeedback(review);
        res.json(review);
    } catch (err) {
        next(err);
    }
});

// POST /reviews/:id/claim — Übergang offen → in_review
// Reviewer "beansprucht" das Review und übernimmt es zur Bearbeitung.
reviewRoutes.post('/reviews/:id/claim', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
        const reviewerId = req.user!.id;

        const claimLookup = await db.query('SELECT session_id FROM reviews WHERE id = $1', [id]);
        if (claimLookup.rows.length === 0) {
            res.status(404).json({ error: { message: 'Review nicht gefunden oder nicht mehr offen', status: 404 } });
            return;
        }
        if (!canGiveFeedback(await getSessionRole(reviewerId, claimLookup.rows[0].session_id))) {
            res.status(403).json({ error: { message: 'Keine Berechtigung (Rolle) für diese Aktion', status: 403 } });
            return;
        }

        const review = await claimReview(id, reviewerId);

        if (!review) {
            res.status(404).json({ error: { message: 'Review nicht gefunden oder nicht mehr offen', status: 404 } });
            return;
        }

        broadcastToSession(review.session_id, { type: 'review.claimed', payload: review });
        void notifyReviewClaimed(review);
        res.json(review);
    } catch (err) {
        next(err);
    }
});

reviewRoutes.get('/reviews/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;

        const sessionLookup = await db.query('SELECT session_id FROM reviews WHERE id = $1', [id]);
        if (sessionLookup.rows.length === 0) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }
        if (!await checkSessionMembership(req.user!.id, sessionLookup.rows[0].session_id)) {
            res.status(403).json({ error: { message: 'Kein Mitglied dieser Session', status: 403 } });
            return;
        }

        const review = await getReview(id);
        if (!review) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }

        res.json(review);
    } catch (err) {
        next(err);
    }
});