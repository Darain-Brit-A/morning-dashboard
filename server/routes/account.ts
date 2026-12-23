import { Router } from 'express';
import { z } from 'zod';
import { loadUser, verifyPassword } from '../auth.ts';
import type { Database } from '../db.ts';
import { HttpError, parse, text } from '../lib/http.ts';

const settings = z
  .object({
    name: text(80),
    theme: z.enum(['system', 'light', 'dark']),
    units: z.enum(['celsius', 'fahrenheit']),
    location: z.object({ name: text(120), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable(),
  })
  .partial();

export function accountRouter(db: Database) {
  const router = Router();

  router.get('/', (req, res) => {
    res.json(loadUser(db, req.userId));
  });

  router.patch('/', (req, res) => {
    const patch = parse(settings, req.body);
    const next = { ...loadUser(db, req.userId), ...patch };
    db.run(
      'UPDATE users SET name=?, theme=?, units=?, location_name=?, latitude=?, longitude=? WHERE id=?',
      next.name, next.theme, next.units, next.location?.name ?? null, next.location?.latitude ?? null, next.location?.longitude ?? null, req.userId,
    );
    res.json(loadUser(db, req.userId));
  });

  router.get('/export', (req, res) => {
    const rows = (table: 'tasks' | 'goals' | 'notes' | 'events') => db.all(`SELECT * FROM ${table} WHERE user_id = ?`, req.userId);
    res.attachment('morning-dashboard-export.json').json({
      exportedAt: new Date().toISOString(),
      account: loadUser(db, req.userId),
      tasks: rows('tasks'),
      goals: rows('goals'),
      notes: rows('notes'),
      events: rows('events'),
    });
  });

  router.delete('/', async (req, res) => {
    const { password } = parse(z.object({ password: z.string().min(1).max(200) }), req.body);
    const row = db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', req.userId)!;
    if (!(await verifyPassword(password, row.password_hash))) throw new HttpError(403, 'Password is incorrect');
    db.run('DELETE FROM users WHERE id = ?', req.userId);
    res.status(204).end();
  });

  return router;
}
