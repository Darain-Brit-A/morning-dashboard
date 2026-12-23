import { Router } from 'express';
import { z } from 'zod';
import type { Task } from '../../shared/types.ts';
import type { Database, Row } from '../db.ts';
import { HttpError, idParam, instant, parse, text } from '../lib/http.ts';

const toTask = (r: Row) => ({
  id: r.id, title: r.title, notes: r.notes, priority: r.priority, dueAt: r.due_at,
  remindAt: r.remind_at, remindedAt: r.reminded_at, completedAt: r.completed_at, createdAt: r.created_at,
}) as Task;

const fields = z.object({
  title: text(200),
  notes: z.string().max(2000),
  priority: z.enum(['high', 'medium', 'low']),
  dueAt: instant.nullable(),
  remindAt: instant.nullable(),
});
const create = fields.partial().required({ title: true });
const update = fields.partial().extend({ completed: z.boolean().optional(), reminded: z.literal(true).optional() });

export function tasksRouter(db: Database) {
  const router = Router();
  const find = (id: number, userId: number) => {
    const row = db.get('SELECT * FROM tasks WHERE id = ? AND user_id = ?', id, userId);
    if (!row) throw new HttpError(404, 'Task not found');
    return toTask(row);
  };

  router.get('/', (req, res) => {
    res.json(db.all('SELECT * FROM tasks WHERE user_id = ? ORDER BY id DESC', req.userId).map(toTask));
  });

  router.post('/', (req, res) => {
    const t = parse(create, req.body);
    const { lastInsertRowid } = db.run(
      'INSERT INTO tasks (user_id, title, notes, priority, due_at, remind_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      req.userId, t.title, t.notes ?? '', t.priority ?? 'medium', t.dueAt ?? null, t.remindAt ?? null, new Date().toISOString(),
    );
    res.status(201).json(find(Number(lastInsertRowid), req.userId));
  });

  router.patch('/:id', (req, res) => {
    const id = idParam(req);
    const patch = parse(update, req.body);
    const t = find(id, req.userId);
    const now = new Date().toISOString();
    const next = { ...t, ...patch };
    // Moving a reminder arms it again.
    let remindedAt = next.remindAt === t.remindAt ? t.remindedAt : null;
    if (patch.reminded) remindedAt = now;
    const completedAt = patch.completed === undefined ? t.completedAt : patch.completed ? (t.completedAt ?? now) : null;
    db.run(
      'UPDATE tasks SET title=?, notes=?, priority=?, due_at=?, remind_at=?, reminded_at=?, completed_at=? WHERE id=? AND user_id=?',
      next.title, next.notes, next.priority, next.dueAt, next.remindAt, remindedAt, completedAt, id, req.userId,
    );
    res.json(find(id, req.userId));
  });

  router.delete('/:id', (req, res) => {
    const { changes } = db.run('DELETE FROM tasks WHERE id = ? AND user_id = ?', idParam(req), req.userId);
    if (!changes) throw new HttpError(404, 'Task not found');
    res.status(204).end();
  });

  return router;
}
