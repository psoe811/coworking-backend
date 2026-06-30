// Privates Arbeitsmodell (Entwurf) — REST. Routen werden in app.ts unter /api eingebunden.
// CRUD: nur der eigene Entwurf (über req.user.id gekeyt). Veröffentlichen: merge=Editor, replace=owner.
import { Router, Request, Response, NextFunction } from 'express';
import { sendError } from '../../utils/http';
import { requireSessionMember, ensureModelEditor, checkSessionOwner } from '../../middleware/authorization';
import { upsertDraft, getDraft, deleteDraft } from './drafts.service';
import { buildPreSnapshot } from '../websocket/controller';
import { broadcastToSession } from '../../utils/broadcast';

export const draftRoutes = Router();

// GET /sessions/:id/draft — meinen Entwurf laden (oder leer).
draftRoutes.get('/sessions/:id/draft', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const draft = await getDraft(req.params.id, req.user!.id);
    res.json(draft ?? { session_id: req.params.id, user_id: req.user!.id, content: '', model_json: null });
  } catch (err) {
    next(err);
  }
});

// PUT /sessions/:id/draft — meinen Entwurf upserten (FE gedrosselt).
draftRoutes.put('/sessions/:id/draft', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { content, model_json } = req.body;
    if (content !== undefined && typeof content !== 'string') {
      sendError(res, 400, 'content muss ein String sein');
      return;
    }
    const draft = await upsertDraft(req.params.id, req.user!.id, content ?? '', model_json ?? null);
    res.json(draft);
  } catch (err) {
    // FK-Violation (23503): Session existiert nicht
    if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === '23503') {
      sendError(res, 404, 'Session nicht gefunden');
      return;
    }
    next(err);
  }
});

// DELETE /sessions/:id/draft — meinen Entwurf verwerfen.
draftRoutes.delete('/sessions/:id/draft', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    await deleteDraft(req.params.id, req.user!.id);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// POST /sessions/:id/draft/publish — Entwurf ins geteilte Doc überführen.
// mode='merge' (additiv, Editor) | mode='replace' (ersetzend, owner). Sichert vorher den Live-Stand,
// broadcastet, liefert den Entwurf zurück → das FE spielt ihn in EINER ydoc.transact ein.
draftRoutes.post('/sessions/:id/draft/publish', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const sessionId = req.params.id;
    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';

    // Rechte: replace nur owner; merge Editor (owner/member).
    if (mode === 'replace') {
      if (!(await checkSessionOwner(req.user!.id, sessionId))) {
        sendError(res, 403, 'Ersetzendes Veröffentlichen ist nur dem Owner erlaubt');
        return;
      }
    } else if (!(await ensureModelEditor(req.user!.id, sessionId, res))) {
      return;
    }

    const draft = await getDraft(sessionId, req.user!.id);
    if (!draft || (draft.content.trim().length === 0 && !draft.model_json)) {
      sendError(res, 400, 'Kein Entwurf zum Veröffentlichen vorhanden');
      return;
    }

    // Auto-Sicherung des aktuellen geteilten Stands (falls jemand verbunden ist) → rückholbar.
    await buildPreSnapshot(sessionId, 'Stand vor Veröffentlichung', 'system:pre-publish');

    broadcastToSession(sessionId, { type: 'draft.published', payload: { by: req.user!.id, mode } });
    res.json({ content: draft.content, model_json: draft.model_json, mode });
  } catch (err) {
    next(err);
  }
});
