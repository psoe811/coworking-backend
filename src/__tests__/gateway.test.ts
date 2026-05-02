import request from 'supertest';
import { app } from '../app';

describe('M3 — API Gateway', () => {

  describe('GET /health', () => {
    it('antwortet mit Status 200', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
    });

    it('gibt status: ok zurück', async () => {
      const res = await request(app).get('/health');
      expect(res.body.status).toBe('ok');
    });
  });

  describe('404 Handler', () => {
    it('gibt 404 für unbekannte Route zurück', async () => {
      const res = await request(app).get('/irgendwas');
      expect(res.status).toBe(404);
    });

    it('antwortet mit JSON, nicht HTML', async () => {
      const res = await request(app).get('/irgendwas');
      expect(res.body.error.status).toBe(404);
    });
  });

  describe('CORS', () => {
    it('setzt Access-Control-Allow-Origin Header', async () => {
      const res = await request(app).get('/health');
      expect(res.headers['access-control-allow-origin']).toBeDefined();
    });
  });

  describe('Auth-Middleware', () => {
    it('lässt Anfragen an /api durch (Platzhalter aktiv)', async () => {
      const res = await request(app).get('/api/sessions');
      expect(res.status).not.toBe(401);
    });
  });

});
