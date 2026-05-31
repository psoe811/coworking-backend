// M8 — Kommentar-Service Tests (REST-API)
// Prüft POST, GET und DELETE /api/comments bzw. /api/sessions/:id/comments.
// DB und Redis werden gemockt — kein laufender Docker nötig.
import request from 'supertest';
import { app } from '../app';
import { db } from '../config/db';

// db.query wird durch eine Jest-Funktion ersetzt, die wir pro Test mit Fake-Daten befüllen.
jest.mock('../config/db', () => ({
  db: { query: jest.fn() },
}));

// Redis wird gemockt — kein echter Pub/Sub nötig im Test.
jest.mock('../config/redis', () => ({
  redis: {
    publish: jest.fn().mockResolvedValue(1),
  },
  subscriber: {
    on: jest.fn(),
    psubscribe: jest.fn().mockResolvedValue(undefined),
  },
  connectRedis: jest.fn().mockResolvedValue(undefined),
}));

// WebSocket-Controller mocken damit broadcastToSession-Aufrufe überprüft werden können.
jest.mock('../services/websocket/controller', () => ({
  broadcastToSession: jest.fn(),
}));

import { broadcastToSession } from '../services/websocket/controller';

// Wiederverwendbarer Fake-Kommentar — entspricht dem was die DB zurückgeben würde.
const FAKE_COMMENT = {
  id: 'comment-uuid-123',
  session_id: 'session-uuid-456',
  author_id: 'dev-user',
  content: 'Testkommentar',
  position: { line: 1, character: 1 },
  created_at: '2026-05-15T10:00:00.000Z',
};

describe('M8 — Kommentar-Service (REST)', () => {

  describe('POST /api/sessions/:id/comments', () => {
    // Hauptpfad: Kommentar mit allen Pflichtfeldern erstellen → DB schreibt, Server antwortet mit 201.
    it('erstellt einen Kommentar und gibt 201 zurück', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [FAKE_COMMENT] });

      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Testkommentar', position: { line: 1, character: 1 } });

      expect(res.status).toBe(201);
      expect(res.body.id).toBe('comment-uuid-123');
      expect(res.body.content).toBe('Testkommentar');
      expect(res.body.author_id).toBe('dev-user');
    });

    // Robustheit: wenn die DB nicht erreichbar ist, muss der Server kontrolliert mit 500 antworten.
    it('gibt 500 zurück bei Datenbankfehler', async () => {
      (db.query as jest.Mock).mockRejectedValueOnce(new Error('DB nicht erreichbar'));

      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Testkommentar' });

      expect(res.status).toBe(500);
    });

    // Abnahmekriterium M8 #1: Kommentar anlegen → erscheint sofort bei allen anderen Nutzern.
    it('sendet nach erfolgreichem Speichern einen WebSocket-Broadcast an die Session', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [FAKE_COMMENT] });

      await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Testkommentar', position: { line: 1, character: 1 } });

      expect(broadcastToSession).toHaveBeenCalledWith(
        'session-uuid-456',
        expect.objectContaining({ type: 'new_comment', payload: FAKE_COMMENT })
      );
    });

    // Sicherheitscheck: bei einem DB-Fehler darf kein halbfertiger Broadcast rausgehen.
    it('sendet keinen Broadcast wenn die Datenbank einen Fehler wirft', async () => {
      (db.query as jest.Mock).mockRejectedValueOnce(new Error('DB nicht erreichbar'));

      await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Testkommentar' });

      expect(broadcastToSession).not.toHaveBeenCalled();
    });

    // Abnahmekriterium M8: content ist Pflichtfeld — ohne Inhalt kein Kommentar.
    // HINWEIS: Erfordert Validierung in comments/routes.ts:
    //   if (!content || content.trim().length === 0) return res.status(400).json(...)
    it('gibt 400 zurück wenn content fehlt', async () => {
      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ position: { line: 1, character: 1 } });

      expect(res.status).toBe(400);
    });

    // Nur aus Leerzeichen bestehender content ist kein gültiger Kommentar.
    it('gibt 400 zurück wenn content nur aus Leerzeichen besteht', async () => {
      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: '   ', position: { line: 1, character: 1 } });

      expect(res.status).toBe(400);
    });
  });

  describe('GET /api/sessions/:id/comments', () => {
    // Normalfall: Session hat Kommentare → alle werden zurückgegeben.
    it('gibt alle Kommentare einer Session zurück', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [FAKE_COMMENT] });

      const res = await request(app).get('/api/sessions/session-uuid-456/comments');

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].id).toBe('comment-uuid-123');
    });

    // Edge Case: Session hat noch keine Kommentare → leeres Array, kein Fehler.
    it('gibt leeres Array zurück wenn keine Kommentare existieren', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

      const res = await request(app).get('/api/sessions/session-uuid-456/comments');

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });
  });

  describe('DELETE /api/comments/:id', () => {
    // Hauptpfad: eigener Kommentar wird gelöscht → 204 + Broadcast.
    it('löscht eigenen Kommentar und gibt 204 zurück', async () => {
      (db.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [{ author_id: 'dev-user', session_id: 'session-uuid-456' }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await request(app).delete('/api/comments/comment-uuid-123');

      expect(res.status).toBe(204);
    });

    // Abnahmekriterium: gelöschter Kommentar erscheint sofort bei allen anderen Clients als entfernt.
    it('sendet nach dem Löschen einen Broadcast mit der korrekten session_id', async () => {
      (db.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [{ author_id: 'dev-user', session_id: 'session-uuid-456' }] })
        .mockResolvedValueOnce({ rows: [] });

      await request(app).delete('/api/comments/comment-uuid-123');

      expect(broadcastToSession).toHaveBeenCalledWith('session-uuid-456', {
        type: 'comment_deleted',
        payload: { id: 'comment-uuid-123' },
      });
    });

    // Sicherheit: kein Broadcast wenn der User nicht der Autor ist.
    it('sendet keinen Broadcast wenn keine Berechtigung vorliegt (403)', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [{ author_id: 'anderer-user', session_id: 'session-uuid-456' }] });

      await request(app).delete('/api/comments/comment-uuid-123');

      expect(broadcastToSession).not.toHaveBeenCalled();
    });

    // Berechtigungsprüfung: fremder Kommentar darf nicht gelöscht werden → 403.
    it('gibt 403 zurück wenn der Kommentar einem anderen Nutzer gehört', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [{ author_id: 'anderer-user', session_id: 'session-uuid-456' }] });

      const res = await request(app).delete('/api/comments/comment-uuid-123');

      expect(res.status).toBe(403);
    });

    // Fehlerfall: unbekannte UUID → DB gibt leeres Ergebnis → 404.
    it('gibt 404 zurück wenn der Kommentar nicht existiert', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

      const res = await request(app).delete('/api/comments/nicht-existent');

      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/sessions/:id/comments — position-Validierung', () => {
    it('akzeptiert einen Kommentar ohne position (optional)', async () => {
      (db.query as jest.Mock).mockResolvedValueOnce({ rows: [FAKE_COMMENT] });

      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Ohne Position' });

      expect(res.status).toBe(201);
    });

    it('gibt 400 zurück wenn position kein Objekt ist', async () => {
      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Test', position: 'falsch' });

      expect(res.status).toBe(400);
    });

    it('gibt 400 zurück wenn position.line kein Integer ist', async () => {
      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Test', position: { line: 1.5, character: 0 } });

      expect(res.status).toBe(400);
    });

    it('gibt 400 zurück wenn position.line negativ ist', async () => {
      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Test', position: { line: -1, character: 0 } });

      expect(res.status).toBe(400);
    });

    it('gibt 400 zurück wenn position.character fehlt', async () => {
      const res = await request(app)
        .post('/api/sessions/session-uuid-456/comments')
        .send({ content: 'Test', position: { line: 1 } });

      expect(res.status).toBe(400);
    });
  });

});