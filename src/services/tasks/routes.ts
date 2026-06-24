// H7 — Aufgaben-/Zuständigkeits-Ebene (REST). Routen werden in app.ts unter /api eingebunden.
// Rollen: anlegen/ändern = owner/member; lesen = alle Mitglieder; löschen = Ersteller oder owner.
import { Router, Request, Response, NextFunction } from 'express';
import { UUID_REGEX } from '../../utils/validation';
import {
  requireModelEditor,
  requireSessionMember,
  ensureModelEditor,
  checkSessionOwner,
} from '../../middleware/authorization';
import { broadcastToSession } from '../websocket/controller';
import { createTask, getTasks, getTask, updateTask, deleteTask, TaskStatus } from './tasks.service';

export const taskRoutes = Router();

const VALID_STATUS: TaskStatus[] = ['open', 'in_progress', 'done'];

// POST /sessions/:id/tasks — Aufgabe anlegen (owner/member)
taskRoutes.post('/sessions/:id/tasks', requireModelEditor, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params;
    const { title, description, assignee_user_id } = req.body;

    if (!title || typeof title !== 'string' || title.trim().length === 0) {
      res.status(400).json({ error: { message: 'title ist ein Pflichtfeld', status: 400 } });
      return;
    }
    if (description !== undefined && description !== null && typeof description !== 'string') {
      res.status(400).json({ error: { message: 'description muss ein String sein', status: 400 } });
      return;
    }
    if (assignee_user_id !== undefined && assignee_user_id !== null && typeof assignee_user_id !== 'string') {
      res.status(400).json({ error: { message: 'assignee_user_id muss ein String sein', status: 400 } });
      return;
    }

    const task = await createTask(id, req.user!.id, {
      title: title.trim(),
      description: description ?? null,
      assigneeUserId: assignee_user_id ?? null,
    });
    broadcastToSession(id, { type: 'task.created', payload: task });
    res.status(201).json(task);
  } catch (err) {
    // FK-Violation (23503): Session existiert nicht
    if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === '23503') {
      res.status(404).json({ error: { message: 'Session nicht gefunden', status: 404 } });
      return;
    }
    next(err);
  }
});

// GET /sessions/:id/tasks — Aufgabenliste (alle Mitglieder)
taskRoutes.get('/sessions/:id/tasks', requireSessionMember, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json(await getTasks(req.params.id));
  } catch (err) {
    next(err);
  }
});

// PATCH /tasks/:taskId — ändern/zuweisen/Status (owner/member; Session aus der Aufgabe aufgelöst)
taskRoutes.patch('/tasks/:taskId', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { taskId } = req.params;
    if (!UUID_REGEX.test(taskId)) {
      res.status(400).json({ error: { message: 'taskId muss eine gültige UUID sein', status: 400 } });
      return;
    }
    const existing = await getTask(taskId);
    if (!existing) {
      res.status(404).json({ error: { message: 'Aufgabe nicht gefunden', status: 404 } });
      return;
    }
    if (!(await ensureModelEditor(req.user!.id, existing.session_id, res))) return;

    const { title, description, assignee_user_id, status } = req.body;
    if (title !== undefined && (typeof title !== 'string' || title.trim().length === 0)) {
      res.status(400).json({ error: { message: 'title darf nicht leer sein', status: 400 } });
      return;
    }
    if (description !== undefined && description !== null && typeof description !== 'string') {
      res.status(400).json({ error: { message: 'description muss ein String sein', status: 400 } });
      return;
    }
    if (assignee_user_id !== undefined && assignee_user_id !== null && typeof assignee_user_id !== 'string') {
      res.status(400).json({ error: { message: 'assignee_user_id muss ein String sein', status: 400 } });
      return;
    }
    if (status !== undefined && !VALID_STATUS.includes(status)) {
      res.status(400).json({ error: { message: "status muss 'open', 'in_progress' oder 'done' sein", status: 400 } });
      return;
    }

    const updated = await updateTask(taskId, {
      title: title !== undefined ? title.trim() : undefined,
      description,
      assigneeUserId: assignee_user_id,
      status,
    });
    broadcastToSession(existing.session_id, { type: 'task.updated', payload: updated });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// DELETE /tasks/:taskId — löschen (Ersteller oder owner)
taskRoutes.delete('/tasks/:taskId', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { taskId } = req.params;
    if (!UUID_REGEX.test(taskId)) {
      res.status(400).json({ error: { message: 'taskId muss eine gültige UUID sein', status: 400 } });
      return;
    }
    const existing = await getTask(taskId);
    if (!existing) {
      res.status(404).json({ error: { message: 'Aufgabe nicht gefunden', status: 404 } });
      return;
    }
    const isOwner = await checkSessionOwner(req.user!.id, existing.session_id);
    if (existing.created_by !== req.user!.id && !isOwner) {
      res.status(403).json({ error: { message: 'Nur der Ersteller oder ein Owner darf die Aufgabe löschen', status: 403 } });
      return;
    }
    await deleteTask(taskId);
    broadcastToSession(existing.session_id, { type: 'task.deleted', payload: { id: taskId } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});
