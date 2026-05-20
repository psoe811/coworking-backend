// M9 — Peer Review Tests
import request from 'supertest';
import { app } from '../app';
import { db } from '../config/db';
import { broadcastToSession } from '../services/websocket/controller';

jest.mock('../config/db', () => ({
    db: {
        query: jest.fn(),
    },
}));

jest.mock('../services/websocket/controller', () => ({
    broadcastToSession: jest.fn(),
}));

const FAKE_SESSION = {
    id: 'session-abc',
};

const FAKE_REVIEW = {
    id: 'review-123',
    session_id: 'session-abc',
    requester_id: 'user-1',
    reviewer_id: null,
    status: 'offen',
    feedback: null,
    created_at: '2026-05-10T12:00:00.000Z',
};

describe('M9 — Peer Review Workflow', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (db.query as jest.Mock).mockReset();
    });

    describe('POST /api/reviews', () => {
        it('erstellt eine neue Review und gibt 201 zurück', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [FAKE_SESSION] })
                .mockResolvedValueOnce({ rows: [FAKE_REVIEW] });

            const res = await request(app)
                .post('/api/reviews')
                .send({
                    sessionId: 'session-abc',
                    requesterId: 'user-1',
                });

            expect(res.status).toBe(201);
            expect(res.body.id).toBe('review-123');
            expect(res.body.requester_id).toBe('user-1');
            expect(res.body.status).toBe('offen');
        });

        it('gibt 400 zurück wenn requesterId fehlt', async () => {
            const res = await request(app)
                .post('/api/reviews')
                .send({
                    sessionId: 'session-abc',
                });

            expect(res.status).toBe(400);
        });

        it('gibt 400 zurück wenn sessionId fehlt', async () => {
            const res = await request(app)
                .post('/api/reviews')
                .send({
                    requesterId: 'user-1',
                });

            expect(res.status).toBe(400);
        });

        it('gibt 404 zurück wenn Session nicht existiert', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .post('/api/reviews')
                .send({
                    sessionId: 'session-abc',
                    requesterId: 'user-1',
                });

            expect(res.status).toBe(404);
        });

        it('sendet WebSocket-Broadcast nach Erstellung', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [FAKE_SESSION] })
                .mockResolvedValueOnce({ rows: [FAKE_REVIEW] });

            await request(app)
                .post('/api/reviews')
                .send({
                    sessionId: 'session-abc',
                    requesterId: 'user-1',
                });

            expect(broadcastToSession).toHaveBeenCalledWith('session-abc', {
                type: 'review.created',
                payload: FAKE_REVIEW,
            });
        });
    });

    describe('POST /api/reviews/:id/feedback', () => {
        it('speichert Feedback erfolgreich', async () => {
            const updatedReview = {
                ...FAKE_REVIEW,
                reviewer_id: 'user-2',
                feedback: 'Sieht gut aus',
                status: 'abgeschlossen',
            };

            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ id: 'review-123' }] }) // Schritt 1: → in_review
                .mockResolvedValueOnce({ rows: [updatedReview] });        // Schritt 2: → abgeschlossen

            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({
                    reviewerId: 'user-2',
                    feedback: 'Sieht gut aus',
                });

            expect(res.status).toBe(200);
            expect(res.body.feedback).toBe('Sieht gut aus');
            expect(res.body.status).toBe('abgeschlossen');
            expect(res.body.reviewer_id).toBe('user-2');
        });

        it('gibt 400 zurück bei leerem Feedback', async () => {
            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({
                    reviewerId: 'user-2',
                    feedback: '',
                });

            expect(res.status).toBe(400);
        });

        it('gibt 400 zurück wenn reviewerId fehlt', async () => {
            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({
                    feedback: 'Test',
                });

            expect(res.status).toBe(400);
        });

        it('gibt 404 zurück wenn Review nicht existiert', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({
                rows: [],
            });

            const res = await request(app)
                .post('/api/reviews/nicht-da/feedback')
                .send({
                    reviewerId: 'user-2',
                    feedback: 'Test',
                });

            expect(res.status).toBe(404);
        });
    });

    describe('GET /api/reviews/:id', () => {
        it('gibt eine Review zurück', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({
                rows: [FAKE_REVIEW],
            });

            const res = await request(app).get('/api/reviews/review-123');

            expect(res.status).toBe(200);
            expect(res.body.id).toBe('review-123');
        });

        it('gibt 404 zurück wenn Review nicht existiert', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({
                rows: [],
            });

            const res = await request(app).get('/api/reviews/nicht-da');

            expect(res.status).toBe(404);
        });

        // Abnahmekriterium M9 #3: Status-Workflow offen → in_review → abgeschlossen.
        // GET muss den Zwischenstatus in_review korrekt zurückgeben.
        it('gibt Status in_review zurück wenn der Reviewer bereits begonnen hat', async () => {
            const inReviewEntry = { ...FAKE_REVIEW, status: 'in_review', reviewer_id: 'user-2' };
            (db.query as jest.Mock).mockResolvedValueOnce({ rows: [inReviewEntry] });

            const res = await request(app).get('/api/reviews/review-123');

            expect(res.status).toBe(200);
            expect(res.body.status).toBe('in_review');
            expect(res.body.reviewer_id).toBe('user-2');
        });
    });

    // ── Status-Workflow Tests ──────────────────────────────────────────────────
    // Abnahmekriterium M9 #3: Status wechselt korrekt durch alle Stufen.

    describe('Status-Workflow', () => {
        it('neu erstellte Review hat immer den Status "offen"', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [FAKE_SESSION] })
                .mockResolvedValueOnce({ rows: [{ ...FAKE_REVIEW, status: 'offen' }] });

            const res = await request(app)
                .post('/api/reviews')
                .send({ sessionId: 'session-abc', requesterId: 'user-1' });

            expect(res.body.status).toBe('offen');
        });

        it('nach Feedback hat die Review Status "abgeschlossen", reviewer_id und feedback sind gesetzt', async () => {
            const completed = {
                ...FAKE_REVIEW,
                status: 'abgeschlossen',
                reviewer_id: 'user-2',
                feedback: 'Alles korrekt',
            };
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ id: 'review-123' }] })
                .mockResolvedValueOnce({ rows: [completed] });

            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ reviewerId: 'user-2', feedback: 'Alles korrekt' });

            expect(res.body.status).toBe('abgeschlossen');
            expect(res.body.reviewer_id).toBe('user-2');
            expect(res.body.feedback).toBe('Alles korrekt');
        });

        it('Feedback mit führenden und nachgestellten Leerzeichen wird angenommen (wird getrimmt)', async () => {
            const completed = { ...FAKE_REVIEW, status: 'abgeschlossen', reviewer_id: 'user-2', feedback: 'Sieht gut aus' };
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ id: 'review-123' }] })
                .mockResolvedValueOnce({ rows: [completed] });

            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ reviewerId: 'user-2', feedback: '  Sieht gut aus  ' });

            expect(res.status).toBe(200);
        });

        it('Feedback das nur aus Leerzeichen besteht wird abgelehnt (400)', async () => {
            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ reviewerId: 'user-2', feedback: '     ' });

            expect(res.status).toBe(400);
        });

        // Abnahmekriterium M9 #3: vollständiger Drei-Stufen-Workflow.
        // HINWEIS: Erfordert Update in review.service.ts — addFeedback muss zwei DB-Queries ausführen:
        //   1) UPDATE reviews SET status = 'in_review', reviewer_id = $1 WHERE id = $2
        //   2) UPDATE reviews SET feedback = $1, status = 'abgeschlossen' WHERE id = $2
        it('durchläuft intern den Status in_review bevor abgeschlossen gesetzt wird', async () => {
            const inReview  = { ...FAKE_REVIEW, status: 'in_review',     reviewer_id: 'user-2' };
            const completed = { ...FAKE_REVIEW, status: 'abgeschlossen', reviewer_id: 'user-2', feedback: 'LGTM' };

            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [inReview] })   // Schritt 1: → in_review
                .mockResolvedValueOnce({ rows: [completed] }); // Schritt 2: → abgeschlossen

            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ reviewerId: 'user-2', feedback: 'LGTM' });

            expect(res.status).toBe(200);
            expect(res.body.status).toBe('abgeschlossen');

            // Zwei DB-Queries müssen ausgeführt worden sein.
            expect(db.query).toHaveBeenCalledTimes(2);

            // Der erste Query muss den in_review-Status setzen.
            const firstSql = (db.query as jest.Mock).mock.calls[0][0] as string;
            expect(firstSql).toContain('in_review');
        });
    });

    // ── Broadcast-Tests ───────────────────────────────────────────────────────
    // Abnahmekriterium M9 #1: Nutzer B erhält WebSocket-Benachrichtigung.

    describe('WebSocket-Broadcasts', () => {
        it('sendet nach Feedback-Abgabe einen Broadcast mit Typ "review.feedback_added"', async () => {
            const completed = {
                ...FAKE_REVIEW,
                session_id: 'session-abc',
                status: 'abgeschlossen',
                reviewer_id: 'user-2',
                feedback: 'LGTM',
            };
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ id: 'review-123' }] })
                .mockResolvedValueOnce({ rows: [completed] });

            await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ reviewerId: 'user-2', feedback: 'LGTM' });

            expect(broadcastToSession).toHaveBeenCalledWith('session-abc', {
                type: 'review.feedback_added',
                payload: completed,
            });
        });

        it('sendet keinen Broadcast wenn das Review beim Feedback nicht gefunden wird', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

            await request(app)
                .post('/api/reviews/nicht-da/feedback')
                .send({ reviewerId: 'user-2', feedback: 'Test' });

            expect(broadcastToSession).not.toHaveBeenCalled();
        });

        it('sendet keinen Broadcast wenn ein Pflichtfeld fehlt (400-Pfad)', async () => {
            await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ feedback: 'Test' }); // reviewerId fehlt

            expect(broadcastToSession).not.toHaveBeenCalled();
        });
    });

    // ── Versions-Bindung ──────────────────────────────────────────────────────
    // Abnahmekriterium M9 #4: Review ist an eine Session und optional eine Version gebunden.
    // HINWEIS: Erfordert Erweiterung in review.service.ts (createReview) und routes.ts:
    //   - createReview muss versionId als optionalen Parameter akzeptieren
    //   - INSERT INTO reviews (..., version_id) VALUES (..., $3)
    //   - RETURNING muss version_id einschließen

    describe('Versions-Bindung', () => {
        it('erstellt eine Review die optional an eine Version gebunden ist', async () => {
            const reviewWithVersion = { ...FAKE_REVIEW, version_id: 'version-uuid-1' };
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [FAKE_SESSION] })
                .mockResolvedValueOnce({ rows: [reviewWithVersion] });

            const res = await request(app)
                .post('/api/reviews')
                .send({ sessionId: 'session-abc', requesterId: 'user-1', versionId: 'version-uuid-1' });

            expect(res.status).toBe(201);
            expect(res.body.version_id).toBe('version-uuid-1');
        });

        it('erstellt eine Review ohne version_id wenn keine Version angegeben wird', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [FAKE_SESSION] })
                .mockResolvedValueOnce({ rows: [FAKE_REVIEW] });

            const res = await request(app)
                .post('/api/reviews')
                .send({ sessionId: 'session-abc', requesterId: 'user-1' });

            expect(res.status).toBe(201);
            // version_id soll nicht im Response auftauchen wenn nicht angegeben
            expect(res.body.version_id).toBeUndefined();
        });

        it('GET gibt version_id zurück wenn die Review an eine Version gebunden ist', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({
                rows: [{ ...FAKE_REVIEW, version_id: 'version-uuid-1' }],
            });

            const res = await request(app).get('/api/reviews/review-123');

            expect(res.status).toBe(200);
            expect(res.body.version_id).toBe('version-uuid-1');
        });
    });
});