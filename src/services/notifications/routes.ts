// M17 — Notification-REST-API: jeder Nutzer sieht und verwaltet NUR seine eigenen Benachrichtigungen.
// Routen werden in app.ts unter /api eingebunden (req.user wird von authMiddleware gesetzt).
import { Request, Response, Router } from 'express';
import { logger } from '../../config/logger';
import { buildDigest, countUnread, getSinceLastVisit, listNotifications, markAllRead, markNotificationRead, markSessionSeen } from './notification.service';
import { requireSessionMember } from '../../middleware/authorization';

export const notificationRoutes = Router();

/**
 * @route   GET /api/notifications
 * @query   {string} [unread] "true" → nur ungelesene
 * @returns {200} Array der eigenen Benachrichtigungen (neueste zuerst)
 */
notificationRoutes.get('/notifications', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  try {
    const rows = await listNotifications(userId, { unreadOnly: req.query.unread === 'true' });
    res.json(rows);
  } catch (err) {
    logger.error({ err, userId }, '[Notifications] Abrufen fehlgeschlagen');
    res.status(500).json({ error: { message: 'Benachrichtigungen konnten nicht abgerufen werden', status: 500 } });
  }
});

/**
 * @route   GET /api/notifications/unread-count
 * @returns {200} { count } — Anzahl ungelesener Benachrichtigungen
 */
notificationRoutes.get('/notifications/unread-count', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  try {
    res.json({ count: await countUnread(userId) });
  } catch (err) {
    logger.error({ err, userId }, '[Notifications] Zähler fehlgeschlagen');
    res.status(500).json({ error: { message: 'Zähler konnte nicht ermittelt werden', status: 500 } });
  }
});

/**
 * @route   POST /api/notifications/:id/read
 * @desc    Eine eigene Benachrichtigung als gelesen markieren
 * @returns {200} aktualisierte Benachrichtigung | {404} nicht gefunden / nicht eigen / schon gelesen
 */
notificationRoutes.post('/notifications/:id/read', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  try {
    const updated = await markNotificationRead(req.params.id, userId);
    if (!updated) {
      res.status(404).json({ error: { message: 'Benachrichtigung nicht gefunden', status: 404 } });
      return;
    }
    res.json(updated);
  } catch (err) {
    logger.error({ err, userId }, '[Notifications] Als gelesen markieren fehlgeschlagen');
    res.status(500).json({ error: { message: 'Benachrichtigung konnte nicht aktualisiert werden', status: 500 } });
  }
});

/**
 * @route   POST /api/notifications/read-all
 * @desc    Alle eigenen ungelesenen Benachrichtigungen als gelesen markieren
 * @returns {200} { updated } — Anzahl aktualisierter Benachrichtigungen
 */
notificationRoutes.post('/notifications/read-all', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  try {
    res.json({ updated: await markAllRead(userId) });
  } catch (err) {
    logger.error({ err, userId }, '[Notifications] Alle als gelesen markieren fehlgeschlagen');
    res.status(500).json({ error: { message: 'Benachrichtigungen konnten nicht aktualisiert werden', status: 500 } });
  }
});

/**
 * @route   POST /api/sessions/:id/seen
 * @desc    Markiert die Session als "jetzt gesehen" (Basis für "seit deinem letzten Besuch").
 * @returns {204} ok | {404} Session nicht gefunden
 */
notificationRoutes.post('/sessions/:id/seen', requireSessionMember, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  try {
    await markSessionSeen(userId, req.params.id);
    res.status(204).send();
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === '23503') {
      res.status(404).json({ error: { message: 'Session nicht gefunden', status: 404 } });
      return;
    }
    logger.error({ err, userId }, '[Notifications] markSessionSeen fehlgeschlagen');
    res.status(500).json({ error: { message: 'Konnte nicht als gesehen markiert werden', status: 500 } });
  }
});

/**
 * @route   GET /api/sessions/:id/since-last-visit
 * @desc    Zähler dessen, was seit dem letzten Besuch von anderen passiert ist.
 * @returns {200} { last_seen_at, new_comments, new_versions, new_reviews }
 */
notificationRoutes.get('/sessions/:id/since-last-visit', requireSessionMember, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  try {
    res.json(await getSinceLastVisit(userId, req.params.id));
  } catch (err) {
    logger.error({ err, userId }, '[Notifications] since-last-visit fehlgeschlagen');
    res.status(500).json({ error: { message: 'Zähler konnte nicht ermittelt werden', status: 500 } });
  }
});

/**
 * @route   GET /api/notifications/digest
 * @desc    Vorschau des eigenen Digests (Zusammenfassung ungelesener Benachrichtigungen).
 *          E-Mail-Versand ist eine separate Aktivierung (SMTP/Cron) — siehe M17_Abschluss.md.
 * @returns {200} { count, subject, lines }
 */
notificationRoutes.get('/notifications/digest', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  try {
    res.json(await buildDigest(userId));
  } catch (err) {
    logger.error({ err, userId }, '[Notifications] digest fehlgeschlagen');
    res.status(500).json({ error: { message: 'Digest konnte nicht erstellt werden', status: 500 } });
  }
});
