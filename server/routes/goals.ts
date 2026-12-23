import { Router } from 'express';
import { z } from 'zod';
import type { Goal } from '../../shared/types.ts';
import type { Database, Row } from '../db.ts';
import { day, HttpError, idParam, parse, text } from '../lib/http.ts';

const toGoal = (r: Row) => ({ id: r.id, date: r.date, title: r.title, done: r.done === 1 }) as Goal;

export function goalsRouter(db: Database) {
  const router = Router();
  const find = (id: number, userId: number) => {
    const row = db.get('SELECT * FROM goals WHERE id = ? AND user_id = ?', id, userId);
    if (!row) throw new HttpError(404, 'Goal not found');
    return toGoal(row);
  };

  router.get('/', (req, res) => {
    res.json(db.all('SELECT * FROM goals WHERE user_id = ? ORDER BY date, id', req.userId).map(toGoal));
  });

  router.post('/', (req, res) => {
    const g = parse(z.object({ title: text(200), date: day }), req.body);
    const { lastInsertRowid } = db.run('INSERT INTO goals (user_id, date, title) VALUES (?, ?, ?)', req.userId, g.date, g.title);
    res.status(201).json(find(Number(lastInsertRowid), req.userId));
  });

  router.patch('/:id', (req, res) => {
    const id = idParam(req);
    const patch = parse(z.object({ title: text(200), done: z.boolean() }).partial(), req.body);
    const next = { ...find(id, req.userId), ...patch };
    db.run('UPDATE goals SET title = ?, done = ? WHERE id = ? AND user_id = ?', next.title, Number(next.done), id, req.userId);
    res.json(find(id, req.userId));
  });

  router.delete('/:id', (req, res) => {
    const { changes } = db.run('DELETE FROM goals WHERE id = ? AND user_id = ?', idParam(req), req.userId);
    if (!changes) throw new HttpError(404, 'Goal not found');
    res.status(204).end();
  });

  return router;
}
