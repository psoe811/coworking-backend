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

// M17: Notification-Service mocken — Wiring-Aufrufe der Routen sollen hier keine DB-Queries auslösen.
jest.mock('../services/notifications/notification.service', () => ({
    notifyReviewCreated: jest.fn(),
    notifyReviewClaimed: jest.fn(),
    notifyReviewFeedback: jest.fn(),
}));

const SESSION_UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

const FAKE_REVIEW = {
    id: 'review-123',
    session_id: SESSION_UUID,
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
                .mockResolvedValueOnce({ rows: [FAKE_REVIEW] });

            const res = await request(app)
                .post('/api/reviews')
                .send({ sessionId: SESSION_UUID });

            expect(res.status).toBe(201);
            expect(res.body.id).toBe('review-123');
            expect(res.body.requester_id).toBe('user-1');
            expect(res.body.status).toBe('offen');
        });

        it('gibt 400 zurück wenn sessionId fehlt', async () => {
            const res = await request(app)
                .post('/api/reviews')
                .send({});

            expect(res.status).toBe(400);
        });

        it('gibt 404 zurück wenn Session nicht existiert', async () => {
            const fkError = Object.assign(new Error('FK violation'), { code: '23503' });
            (db.query as jest.Mock).mockRejectedValueOnce(fkError);

            const res = await request(app)
                .post('/api/reviews')
                .send({ sessionId: SESSION_UUID });

            expect(res.status).toBe(404);
        });

        it('sendet WebSocket-Broadcast nach Erstellung', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [FAKE_REVIEW] });

            await request(app)
                .post('/api/reviews')
                .send({ sessionId: SESSION_UUID });

            expect(broadcastToSession).toHaveBeenCalledWith(SESSION_UUID, {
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
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [updatedReview] });               // Atomarer UPDATE → abgeschlossen

            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ feedback: 'Sieht gut aus' });

            expect(res.status).toBe(200);
            expect(res.body.feedback).toBe('Sieht gut aus');
            expect(res.body.status).toBe('abgeschlossen');
            expect(res.body.reviewer_id).toBe('user-2');
        });

        it('gibt 400 zurück bei leerem Feedback', async () => {
            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ feedback: '' });

            expect(res.status).toBe(400);
        });

        it('gibt 400 zurück wenn feedback fehlt', async () => {
            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({});

            expect(res.status).toBe(400);
        });

        it('gibt 404 zurück wenn Review nicht existiert', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .post('/api/reviews/nicht-da/feedback')
                .send({ feedback: 'Test' });

            expect(res.status).toBe(404);
        });
    });

    describe('GET /api/reviews/:id', () => {
        it('gibt eine Review zurück', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [FAKE_REVIEW] })                  // Review
                .mockResolvedValueOnce({ rows: [] });                            // M23: zugehörige Kommentare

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
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [inReviewEntry] })                // Review
                .mockResolvedValueOnce({ rows: [] });                            // M23: zugehörige Kommentare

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
                .mockResolvedValueOnce({ rows: [{ ...FAKE_REVIEW, status: 'offen' }] });

            const res = await request(app)
                .post('/api/reviews')
                .send({ sessionId: SESSION_UUID });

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
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [completed] });                   // Atomarer UPDATE → abgeschlossen

            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ feedback: 'Alles korrekt' });

            expect(res.body.status).toBe('abgeschlossen');
            expect(res.body.reviewer_id).toBe('user-2');
            expect(res.body.feedback).toBe('Alles korrekt');
        });

        it('Feedback mit führenden und nachgestellten Leerzeichen wird angenommen (wird getrimmt)', async () => {
            const completed = { ...FAKE_REVIEW, status: 'abgeschlossen', reviewer_id: 'user-2', feedback: 'Sieht gut aus' };
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [completed] });                   // Atomarer UPDATE

            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ feedback: '  Sieht gut aus  ' });

            expect(res.status).toBe(200);
        });

        it('Feedback das nur aus Leerzeichen besteht wird abgelehnt (400)', async () => {
            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ feedback: '     ' });

            expect(res.status).toBe(400);
        });

        // Abnahmekriterium M9 #3: Übergang direkt auf abgeschlossen via atomarem UPDATE.
        // Reviewer-ID, Feedback und Status werden in einer einzigen Query gesetzt.
        it('setzt Status, reviewer_id und feedback in einem atomaren Query direkt auf "abgeschlossen"', async () => {
            const completed = { ...FAKE_REVIEW, status: 'abgeschlossen', reviewer_id: 'user-2', feedback: 'LGTM' };

            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [completed] });                   // atomarer UPDATE → abgeschlossen

            const res = await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ feedback: 'LGTM' });

            expect(res.status).toBe(200);
            expect(res.body.status).toBe('abgeschlossen');

            // 2 Queries: N1-pre-fetch (SELECT session_id) + atomarer UPDATE (kein 2-Schritt-Prozess).
            expect(db.query).toHaveBeenCalledTimes(2);

            // Der zweite Query (Service) muss direkt auf abgeschlossen setzen.
            const sql = (db.query as jest.Mock).mock.calls[1][0] as string;
            expect(sql).toContain('abgeschlossen');
        });
    });

    // ── Broadcast-Tests ───────────────────────────────────────────────────────
    // Abnahmekriterium M9 #1: Nutzer B erhält WebSocket-Benachrichtigung.

    describe('WebSocket-Broadcasts', () => {
        it('sendet nach Feedback-Abgabe einen Broadcast mit Typ "review.feedback_added"', async () => {
            const completed = {
                ...FAKE_REVIEW,
                session_id: SESSION_UUID,
                status: 'abgeschlossen',
                reviewer_id: 'user-2',
                feedback: 'LGTM',
            };
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [completed] });                   // Atomarer UPDATE → abgeschlossen

            await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({ feedback: 'LGTM' });

            expect(broadcastToSession).toHaveBeenCalledWith(SESSION_UUID, {
                type: 'review.feedback_added',
                payload: completed,
            });
        });

        it('sendet keinen Broadcast wenn das Review beim Feedback nicht gefunden wird', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

            await request(app)
                .post('/api/reviews/nicht-da/feedback')
                .send({ feedback: 'Test' });

            expect(broadcastToSession).not.toHaveBeenCalled();
        });

        it('sendet keinen Broadcast wenn feedback fehlt (400-Pfad)', async () => {
            await request(app)
                .post('/api/reviews/review-123/feedback')
                .send({});

            expect(broadcastToSession).not.toHaveBeenCalled();
        });
    });

    // ── Versions-Bindung ──────────────────────────────────────────────────────
    // Abnahmekriterium M9 #4: Review ist an eine Session und optional eine Version gebunden.

    describe('Versions-Bindung', () => {
        it('erstellt eine Review die optional an eine Version gebunden ist', async () => {
            const reviewWithVersion = { ...FAKE_REVIEW, version_id: '11111111-2222-3333-4444-555555555555' };
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [reviewWithVersion] });

            const res = await request(app)
                .post('/api/reviews')
                .send({ sessionId: SESSION_UUID, versionId: '11111111-2222-3333-4444-555555555555' });

            expect(res.status).toBe(201);
            expect(res.body.version_id).toBe('11111111-2222-3333-4444-555555555555');
        });

        it('übergibt versionId korrekt als SQL-Parameter an die Datenbank', async () => {
            const reviewWithVersion = { ...FAKE_REVIEW, version_id: '11111111-2222-3333-4444-555555555555' };
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [reviewWithVersion] });

            await request(app)
                .post('/api/reviews')
                .send({ sessionId: SESSION_UUID, versionId: '11111111-2222-3333-4444-555555555555' });

            const callParams = (db.query as jest.Mock).mock.calls[0][1] as unknown[];
            expect(callParams).toContain('11111111-2222-3333-4444-555555555555');
        });

        it('übergibt null als version_id wenn keine Version angegeben wird', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [FAKE_REVIEW] });

            await request(app)
                .post('/api/reviews')
                .send({ sessionId: SESSION_UUID });

            const callParams = (db.query as jest.Mock).mock.calls[0][1] as unknown[];
            expect(callParams[2]).toBeNull();
        });

        it('erstellt eine Review ohne version_id wenn keine Version angegeben wird', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [FAKE_REVIEW] });

            const res = await request(app)
                .post('/api/reviews')
                .send({ sessionId: SESSION_UUID });

            expect(res.status).toBe(201);
            expect(res.body.version_id).toBeUndefined();
        });

        it('GET gibt version_id zurück wenn die Review an eine Version gebunden ist', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] })                                           // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [{ ...FAKE_REVIEW, version_id: '11111111-2222-3333-4444-555555555555' }] }) // Review
                .mockResolvedValueOnce({ rows: [] });                                                                       // M23: zugehörige Kommentare

            const res = await request(app).get('/api/reviews/review-123');

            expect(res.status).toBe(200);
            expect(res.body.version_id).toBe('11111111-2222-3333-4444-555555555555');
        });
    });

    // ── Claim-Route (offen → in_review) ──────────────────────────────────────
    // Abnahmekriterium M9 #3: Status-Workflow offen → in_review → abgeschlossen.
    // POST /reviews/:id/claim setzt den Status auf in_review und weist den Reviewer zu.

    describe('POST /api/reviews/:id/claim', () => {
        const CLAIMED_REVIEW = {
            ...FAKE_REVIEW,
            status: 'in_review',
            reviewer_id: 'user-2',
        };

        it('setzt Status auf in_review und gibt 200 zurück', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [CLAIMED_REVIEW] });

            const res = await request(app).post('/api/reviews/review-123/claim').send({});

            expect(res.status).toBe(200);
            expect(res.body.status).toBe('in_review');
            expect(res.body.reviewer_id).toBe('user-2');
        });

        it('gibt 404 zurück wenn die Review nicht existiert oder nicht mehr offen ist', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

            const res = await request(app).post('/api/reviews/nicht-da/claim').send({});

            expect(res.status).toBe(404);
        });

        it('sendet einen Broadcast mit Typ "review.claimed" nach erfolgreichem Claim', async () => {
            (db.query as jest.Mock)
                .mockResolvedValueOnce({ rows: [{ session_id: SESSION_UUID }] }) // N1: pre-fetch session_id
                .mockResolvedValueOnce({ rows: [CLAIMED_REVIEW] });

            await request(app).post('/api/reviews/review-123/claim').send({});

            expect(broadcastToSession).toHaveBeenCalledWith(SESSION_UUID, {
                type: 'review.claimed',
                payload: CLAIMED_REVIEW,
            });
        });

        it('sendet keinen Broadcast wenn das Review nicht gefunden wird', async () => {
            (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

            await request(app).post('/api/reviews/nicht-da/claim').send({});

            expect(broadcastToSession).not.toHaveBeenCalled();
        });
    });
});