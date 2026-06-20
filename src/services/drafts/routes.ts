// Privates Arbeitsmodell (Entwurf) — REST. Routen werden in app.ts unter /api eingebunden.
// CRUD: nur der eigene Entwurf (über req.user.id gekeyt). Veröffentlichen: merge=Editor, replace=owner.
import { Router, Request, Response, NextFunction } from 'express';
import { requireSessionMember, ensureModelEditor, checkSessionOwner } from '../../middleware/authorization';
import { upsertDraft, getDraft, deleteDraft } from './drafts.service';
import { broadcastToSession, buildPreSnapshot } from '../websocket/controller';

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
      res.status(400).json({ error: { message: 'content muss ein String sein', status: 400 } });
      return;
    }
    const draft = await upsertDraft(req.params.id, req.user!.id, content ?? '', model_json ?? null);
    res.json(draft);
  } catch (err) {
    // FK-Violation (23503): Session existiert nicht
    if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === '23503') {
      res.status(404).json({ error: { message: 'Session nicht gefunden', status: 404 } });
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
        res.status(403).json({ error: { message: 'Ersetzendes Veröffentlichen ist nur dem Owner erlaubt', status: 403 } });
        return;
      }
    } else if (!(await ensureModelEditor(req.user!.id, sessionId, res))) {
      return;
    }

    const draft = await getDraft(sessionId, req.user!.id);
    if (!draft || (draft.content.trim().length === 0 && !draft.model_json)) {
      res.status(400).json({ error: { message: 'Kein Entwurf zum Veröffentlichen vorhanden', status: 400 } });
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
