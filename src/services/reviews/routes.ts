// Peer-Review-Service: ermöglicht strukturiertes gegenseitiges Feedback zwischen Usern.
// Ein Review wird angefragt, ein anderer Nutzer gibt Feedback darauf.
// Routen werden in app.ts unter /api eingebunden.

import { Router, Request, Response, NextFunction } from 'express';
import { addFeedback, createReview, getReview, sessionExists, } from './review.service';
import { broadcastToSession } from '../websocket/controller';

export const reviewRoutes = Router();

// POST /api/reviews
// Neue Review-Anfrage erstellen
reviewRoutes.post('/reviews', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { sessionId } = req.body;
        const requesterId = req.user!.id;

        if (!sessionId) {
            return res.status(400).json({
                error: {
                    message: 'sessionId ist erforderlich',
                    status: 400,
                },
            });
        }

        const exists = await sessionExists(sessionId);

        if (!exists) {
            return res.status(404).json({
                error: {
                    message: 'Session nicht gefunden',
                    status: 404,
                },
            });
        }

        const review = await createReview(sessionId, requesterId);

        broadcastToSession(sessionId, {
            type: 'review.created',
            payload: review,
        });

        return res.status(201).json(review);
    } catch (err) {
        return next(err);
    }
});

// POST /api/reviews/:id/feedback
// Feedback zu einer bestehenden Review-Anfrage abgeben
reviewRoutes.post('/reviews/:id/feedback', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = req.params;
        const { feedback } = req.body;
        const reviewerId = req.user!.id;

        if (!feedback || typeof feedback !== 'string' || feedback.trim().length === 0) {
            return res.status(400).json({
                error: {
                    message: 'feedback ist erforderlich',
                    status: 400,
                },
            });
        }

        const review = await addFeedback(id, reviewerId, feedback);

        if (!review) {
            return res.status(404).json({
                error: {
                    message: 'Review nicht gefunden',
                    status: 404,
                },
            });
        }

        broadcastToSession(review.session_id, {
            type: 'review.feedback_added',
            payload: review,
        });

        return res.json(review);
    } catch (err) {
        return next(err);
    }
});

// GET /api/reviews/:id
// Status und Inhalt eines Reviews abrufen
reviewRoutes.get('/reviews/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = req.params;

        const review = await getReview(id);

        if (!review) {
            return res.status(404).json({
                error: {
                    message: 'Review nicht gefunden',
                    status: 404,
                },
            });
        }

        return res.json(review);
    } catch (err) {
        return next(err);
    }
});