import { Router, Request, Response, NextFunction } from 'express';
import { addFeedback, createReview, getReview, getReviewMeta, isAssignee, closeReview, claimReview, ReviewAudience, Verdict } from './review.service';
import { broadcastToSession } from '../websocket/controller';
import { notifyReviewCreated, notifyReviewFeedback } from '../notifications/notification.service';
import { UUID_REGEX } from '../../utils/validation';
import { db } from '../../config/db';
import { checkSessionMembership, checkSessionOwner, ensureReviewer } from '../../middleware/authorization';

export const reviewRoutes = Router();

const VALID_VERDICT: Verdict[] = ['approved', 'changes_requested', 'rejected'];

// POST /reviews — Anfrage anlegen (owner/member). versionId PFLICHT (Review nur aus gespeichertem Stand).
// audience='all' → jeder owner/member darf reviewen; 'selected' → nur die assignees.
reviewRoutes.post('/reviews', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { sessionId, versionId, audience, assignees } = req.body;
        const requesterId = req.user!.id;

        if (!sessionId || typeof sessionId !== 'string' || !UUID_REGEX.test(sessionId)) {
            res.status(400).json({ error: { message: 'sessionId muss eine gültige UUID sein', status: 400 } });
            return;
        }
        if (!versionId || typeof versionId !== 'string' || !UUID_REGEX.test(versionId)) {
            res.status(400).json({ error: { message: 'versionId ist Pflicht (Review nur aus einem gespeicherten Stand)', status: 400 } });
            return;
        }
        const aud: ReviewAudience = audience === 'selected' ? 'selected' : 'all';
        const list: string[] = Array.isArray(assignees) ? assignees.filter((u: unknown) => typeof u === 'string') : [];
        if (aud === 'selected' && list.length === 0) {
            res.status(400).json({ error: { message: "audience='selected' erfordert mindestens einen assignee", status: 400 } });
            return;
        }

        if (!(await ensureReviewer(requesterId, sessionId, res))) return;

        // Version muss existieren UND zu dieser Session gehören.
        const v = await db.query('SELECT session_id FROM history WHERE id = $1', [versionId]);
        if (v.rows.length === 0 || v.rows[0].session_id !== sessionId) {
            res.status(400).json({ error: { message: 'versionId ungültig oder gehört zu einer anderen Session', status: 400 } });
            return;
        }

        const created = await createReview(sessionId, requesterId, versionId, aud, list);
        const review = await getReview(created.id);
        // Flaches version_number zusätzlich zum verschachtelten version-Objekt mitgeben — die
        // Liste GET /sessions/:id/reviews liefert version_number bereits flach (Frontend prüft
        // im Template darauf, um den Vorschau-Bereich anzuzeigen). Ohne das blieb dieser Bereich
        // sowohl beim Anfragenden (optimistischer lokaler Push) als auch bei anderen (WS-Broadcast)
        // leer, bis der nächste periodische Reviews-Poll die Liste in der richtigen Form nachlud.
        const payload = { ...review, version_number: review?.version?.version_number ?? null };
        broadcastToSession(sessionId, { type: 'review.created', payload });
        void notifyReviewCreated(created, list);
        res.status(201).json(payload);
    } catch (err) {
        if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === '23503') {
            res.status(404).json({ error: { message: 'Session nicht gefunden', status: 404 } });
            return;
        }
        next(err);
    }
});

// POST /reviews/:id/feedback — MEIN Feedback abgeben (owner/member; bei 'selected' nur Assignees). Upsert.
reviewRoutes.post('/reviews/:id/feedback', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
        const { feedback, verdict } = req.body;
        const authorId = req.user!.id;

        if (!feedback || typeof feedback !== 'string' || feedback.trim().length === 0) {
            res.status(400).json({ error: { message: 'feedback ist erforderlich', status: 400 } });
            return;
        }
        if (verdict !== undefined && verdict !== null && !VALID_VERDICT.includes(verdict)) {
            res.status(400).json({ error: { message: "verdict muss 'approved', 'changes_requested' oder 'rejected' sein", status: 400 } });
            return;
        }

        const meta = await getReviewMeta(id);
        if (!meta) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }
        if (!(await ensureReviewer(authorId, meta.session_id, res))) return;
        if (meta.audience === 'selected' && !(await isAssignee(id, authorId))) {
            res.status(403).json({ error: { message: 'Du wurdest für dieses Review nicht angefragt', status: 403 } });
            return;
        }

        const review = await addFeedback(id, authorId, feedback, verdict ?? null);
        broadcastToSession(meta.session_id, { type: 'review.feedback_added', payload: review });
        void notifyReviewFeedback({ id, session_id: meta.session_id, requester_id: meta.requester_id }, authorId);
        res.json(review);
    } catch (err) {
        next(err);
    }
});

// POST /reviews/:id/claim — ein Reviewer (owner/member) "übernimmt" das Review, indem er sich
// selbst als Assignee einträgt (Multi-Reviewer-konform, KEIN reviewer_id). Idempotent.
reviewRoutes.post('/reviews/:id/claim', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
        const userId = req.user!.id;

        const meta = await getReviewMeta(id);
        if (!meta) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }
        // Nur owner/member nehmen an Peer Reviews teil.
        if (!(await ensureReviewer(userId, meta.session_id, res))) return;

        const review = await claimReview(id, userId);
        broadcastToSession(meta.session_id, { type: 'review.claimed', payload: review });
        res.json(review);
    } catch (err) {
        next(err);
    }
});

// POST /reviews/:id/close — abschließen (Anfrager oder owner). Für audience='all' der explizite Abschluss.
reviewRoutes.post('/reviews/:id/close', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
        const meta = await getReviewMeta(id);
        if (!meta) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }
        if (meta.requester_id !== req.user!.id && !(await checkSessionOwner(req.user!.id, meta.session_id))) {
            res.status(403).json({ error: { message: 'Nur der Anfrager oder ein Owner darf abschließen', status: 403 } });
            return;
        }
        const review = await closeReview(id);
        broadcastToSession(meta.session_id, { type: 'review.closed', payload: review });
        res.json(review);
    } catch (err) {
        next(err);
    }
});

reviewRoutes.get('/reviews/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
        const meta = await getReviewMeta(id);
        if (!meta) {
            res.status(404).json({ error: { message: 'Review nicht gefunden', status: 404 } });
            return;
        }
        if (!await checkSessionMembership(req.user!.id, meta.session_id)) {
            res.status(403).json({ error: { message: 'Kein Mitglied dieser Session', status: 403 } });
            return;
        }
        res.json(await getReview(id));
    } catch (err) {
        next(err);
    }
});
