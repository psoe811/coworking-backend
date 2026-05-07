// Peer-Review-Service: ermöglicht strukturiertes gegenseitiges Feedback zwischen User
// Ein Review wird angefragt, ein anderer Nutzer gibt Feedback darauf.
// Routen werden in app.ts unter /api eingebunden.
import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../../config/db';

export const reviewRoutes = Router();



// POST /api/reviews
// Neue Review-Anfrage erstellen
reviewRoutes.post('/reviews', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { sessionId, reviewerId } = req.body;

        if (!sessionId || !reviewerId) {
            return res.status(400).json({
                error: {
                    message: 'sessionId und reviewerId sind erforderlich',
                    status: 400,
                },
            });
        }

        const result = await db.query(
            `
      INSERT INTO reviews (session_id, reviewer_id, status, feedback)
      VALUES ($1, $2, 'offen', NULL)
      RETURNING id, session_id, reviewer_id, status, feedback, created_at
      `,
            [sessionId, reviewerId]
        );

        return res.status(201).json(result.rows[0]);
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

        if (!feedback || typeof feedback !== 'string' || feedback.trim().length === 0) {
            return res.status(400).json({
                error: {
                    message: 'feedback ist erforderlich',
                    status: 400,
                },
            });
        }

        const result = await db.query(
            `
      UPDATE reviews
      SET feedback = $1,
          status = 'abgeschlossen'
      WHERE id = $2
      RETURNING id, session_id, reviewer_id, status, feedback, created_at
      `,
            [feedback.trim(), id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: {
                    message: 'Review nicht gefunden',
                    status: 404,
                },
            });
        }

        return res.json(result.rows[0]);
    } catch (err) {
        return next(err);
    }
});

// GET /api/reviews/:id
// Status und Inhalt eines Reviews abrufen
reviewRoutes.get('/reviews/:id', async (req, res, next) => {
    try {
        const { id } = req.params;

        const result = await db.query(
            `
      SELECT id, session_id, reviewer_id, status, feedback, created_at
      FROM reviews
      WHERE id = $1
      `,
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: {
                    message: 'Review nicht gefunden',
                    status: 404,
                },
            });
        }

        return res.json(result.rows[0]);
    } catch (err) {
        return next(err);
    }
});