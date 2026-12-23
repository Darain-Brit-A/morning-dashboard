import { Router } from 'express';
import { z } from 'zod';
import type { Note } from '../../shared/types.ts';
import type { Database, Row } from '../db.ts';
import { HttpError, idParam, instant, parse, text } from '../lib/http.ts';

const toNote = (r: Row) => ({
  id: r.id, kind: r.kind, body: r.body, pinned: r.pinned === 1, remindAt: r.remind_at,
  remindedAt: r.reminded_at, createdAt: r.created_at, updatedAt: r.updated_at,
}) as Note;

const fields = z.object({
  kind: z.enum(['note', 'idea', 'reminder', 'info']),
  body: text(10_000),
  pinned: z.boolean(),
  remindAt: instant.nullable(),
});

export function notesRouter(db: Database) {
  const router = Router();
  const find = (id: number, userId: number) => {
    const row = db.get('SELECT * FROM notes WHERE id = ? AND user_id = ?', id, userId);
    if (!row) throw new HttpError(404, 'Note not found');
    return toNote(row);
  };

  router.get('/', (req, res) => {
    res.json(db.all('SELECT * FROM notes WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC, id DESC', req.userId).map(toNote));
  });

  router.post('/', (req, res) => {
    const n = parse(fields.partial().required({ body: true }), req.body);
    const now = new Date().toISOString();
    const { lastInsertRowid } = db.run(
      'INSERT INTO notes (user_id, kind, body, pinned, remind_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      req.userId, n.kind ?? 'note', n.body, Number(n.pinned ?? false), n.remindAt ?? null, now, now,
    );
    res.status(201).json(find(Number(lastInsertRowid), req.userId));
  });

  router.patch('/:id', (req, res) => {
    const id = idParam(req);
    const patch = parse(fields.partial().extend({ reminded: z.literal(true).optional() }), req.body);
    const n = find(id, req.userId);
    const now = new Date().toISOString();
    const next = { ...n, ...patch };
    let remindedAt = next.remindAt === n.remindAt ? n.remindedAt : null;
    if (patch.reminded) remindedAt = now;
    const edited = patch.body !== undefined || patch.kind !== undefined;
    db.run(
      'UPDATE notes SET kind=?, body=?, pinned=?, remind_at=?, reminded_at=?, updated_at=? WHERE id=? AND user_id=?',
      next.kind, next.body, Number(next.pinned), next.remindAt, remindedAt, edited ? now : n.updatedAt, id, req.userId,
    );
    res.json(find(id, req.userId));
  });

  router.delete('/:id', (req, res) => {
    const { changes } = db.run('DELETE FROM notes WHERE id = ? AND user_id = ?', idParam(req), req.userId);
    if (!changes) throw new HttpError(404, 'Note not found');
    res.status(204).end();
  });

  return router;
}
