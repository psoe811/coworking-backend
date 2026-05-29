import { Router, Request, Response, NextFunction } from 'express';
import { addFeedback, createReview, getReview } from './review.service';
import { broadcastToSession } from '../websocket/controller';

export const reviewRoutes = Router();

reviewRoutes.post('/reviews', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { sessionId } = req.body;
        const requesterId = req.user!.id;

        if (!sessionId) {
            res.status(400).json({ error: { message: 'sessionId ist erforderlich', status: 400 } });
            return;
        }

        const review = await createReview(sessionId, requesterId);
        broadcastToSession(sessionId, { type: 'review.created', payload: review });
        res.status(201).json(review);
    } catch (err: any) {
        // PostgreSQL FK-Violation (23503): Session existiert nicht
        if (err.code === '23503') {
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

        const review = await addFeedback(id, reviewerId, feedback);

        if (!review) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }

        broadcastToSession(review.session_id, { type: 'review.feedback_added', payload: review });
        res.json(review);
    } catch (err) {
        next(err);
    }
});

reviewRoutes.get('/reviews/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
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