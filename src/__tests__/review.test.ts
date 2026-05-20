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

            (db.query as jest.Mock).mockResolvedValueOnce({
                rows: [updatedReview],
            });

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
    });
});