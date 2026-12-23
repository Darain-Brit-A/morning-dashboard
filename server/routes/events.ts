import { Router } from 'express';
import { z } from 'zod';
import type { CalendarEvent, Feed } from '../../shared/types.ts';
import type { Database, Row } from '../db.ts';
import { day, HttpError, idParam, instant, parse, text } from '../lib/http.ts';
import { assertCalendar, expandCalendar } from '../lib/ics.ts';
import { checkFeedUrl, safeFetchText } from '../lib/safeFetch.ts';

const STALE_MS = 15 * 60_000;
const MAX_FEEDS = 10;

const toEvent = (r: Row): CalendarEvent => ({
  id: `l${r.id}`, title: r.title as string, start: r.start as string, end: r.end as string,
  allDay: r.all_day === 1, location: r.location as string, feedId: null, calendar: 'My calendar',
});
const toFeed = (r: Row): Feed => ({
  id: r.id as number,
  name: r.name as string,
  // The full address is a secret (it grants read access), so only the host leaves the server.
  host: r.url ? new URL(r.url as string).hostname : null,
  lastSyncedAt: r.last_synced_at as string | null,
  lastError: r.last_error as string | null,
});

const base = { title: text(200), location: z.string().trim().max(200).default('') };
const eventBody = z
  .discriminatedUnion('allDay', [
    z.object({ ...base, allDay: z.literal(false), start: instant, end: instant }),
    z.object({ ...base, allDay: z.literal(true), start: day, end: day }),
  ])
  .refine((e) => (e.allDay ? e.end > e.start : e.end >= e.start), { message: 'The end must not be before the start', path: ['end'] });

export function eventsRouter(db: Database, fetchText: (url: string) => Promise<string> = safeFetchText) {
  const router = Router();

  async function sync(feed: Row) {
    const now = new Date().toISOString();
    try {
      const ics = await fetchText(feed.url as string);
      assertCalendar(ics);
      db.run('UPDATE feeds SET ics = ?, last_synced_at = ?, last_error = NULL WHERE id = ?', ics, now, feed.id!);
    } catch (err) {
      // Keep the last good copy and tell the user why it is stale.
      const message = err instanceof HttpError ? err.message : 'Sync failed';
      db.run('UPDATE feeds SET last_synced_at = ?, last_error = ? WHERE id = ?', now, message, feed.id!);
    }
  }

  router.get('/', async (req, res) => {
    const q = parse(z.object({ from: instant, to: instant }), req.query);
    const from = new Date(q.from);
    const to = new Date(q.to);
    if (to <= from || to.getTime() - from.getTime() > 100 * 86_400_000) throw new HttpError(422, 'Choose a range of up to 100 days');

    const stale = new Date(Date.now() - STALE_MS).toISOString();
    await Promise.all(
      db.all('SELECT * FROM feeds WHERE user_id = ? AND url IS NOT NULL AND (last_synced_at IS NULL OR last_synced_at < ?)', req.userId, stale).map(sync),
    );

    const dayFrom = new Date(from.getTime() - 86_400_000).toISOString().slice(0, 10);
    const dayTo = new Date(to.getTime() + 86_400_000).toISOString().slice(0, 10);
    const events = db
      .all(
        `SELECT * FROM events WHERE user_id = ? AND (
           (all_day = 0 AND start < ? AND (end > ? OR start >= ?)) OR (all_day = 1 AND start <= ? AND end >= ?))`,
        req.userId, q.to, q.from, q.from, dayTo, dayFrom,
      )
      .map(toEvent);
    for (const feed of db.all('SELECT id, name, ics FROM feeds WHERE user_id = ?', req.userId)) {
      try {
        events.push(...expandCalendar(feed.ics as string, from, to, { id: feed.id as number, name: feed.name as string }));
      } catch (err) {
        // One malformed calendar must not hide all the others.
        console.error(`Calendar ${feed.id} could not be read:`, (err as Error).message);
        db.run('UPDATE feeds SET last_error = ? WHERE id = ?', 'Some events in this calendar could not be read', feed.id!);
      }
    }
    res.json(events);
  });

  const find = (id: number, userId: number) => {
    const row = db.get('SELECT * FROM events WHERE id = ? AND user_id = ?', id, userId);
    if (!row) throw new HttpError(404, 'Event not found');
    return toEvent(row);
  };

  router.post('/', (req, res) => {
    const e = parse(eventBody, req.body);
    const { lastInsertRowid } = db.run(
      'INSERT INTO events (user_id, title, start, end, all_day, location) VALUES (?, ?, ?, ?, ?, ?)',
      req.userId, e.title, e.start, e.end, Number(e.allDay), e.location,
    );
    res.status(201).json(find(Number(lastInsertRowid), req.userId));
  });

  router.put('/:id', (req, res) => {
    const id = idParam(req);
    const e = parse(eventBody, req.body);
    find(id, req.userId);
    db.run(
      'UPDATE events SET title=?, start=?, end=?, all_day=?, location=? WHERE id=? AND user_id=?',
      e.title, e.start, e.end, Number(e.allDay), e.location, id, req.userId,
    );
    res.json(find(id, req.userId));
  });

  router.delete('/:id', (req, res) => {
    const { changes } = db.run('DELETE FROM events WHERE id = ? AND user_id = ?', idParam(req), req.userId);
    if (!changes) throw new HttpError(404, 'Event not found');
    res.status(204).end();
  });

  const findFeed = (id: number, userId: number) => {
    const row = db.get('SELECT * FROM feeds WHERE id = ? AND user_id = ?', id, userId);
    if (!row) throw new HttpError(404, 'Calendar not found');
    return row;
  };

  router.get('/feeds', (req, res) => {
    res.json(db.all('SELECT * FROM feeds WHERE user_id = ? ORDER BY id', req.userId).map(toFeed));
  });

  router.post('/feeds', async (req, res) => {
    const body = parse(
      z.object({ name: text(80), url: z.string().trim().max(2000).optional(), ics: z.string().max(2 * 1024 * 1024).optional() })
        .refine((b) => !!b.url !== !!b.ics, 'Provide either a calendar address or an .ics file'),
      req.body,
    );
    const { count } = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM feeds WHERE user_id = ?', req.userId)!;
    if (count >= MAX_FEEDS) throw new HttpError(422, `You can connect up to ${MAX_FEEDS} calendars`);
    const url = body.url ? checkFeedUrl(body.url).href : null;
    const ics = url ? await fetchText(url) : body.ics!;
    assertCalendar(ics);
    const { lastInsertRowid } = db.run(
      'INSERT INTO feeds (user_id, name, url, ics, last_synced_at) VALUES (?, ?, ?, ?, ?)',
      req.userId, body.name, url, ics, new Date().toISOString(),
    );
    res.status(201).json(toFeed(findFeed(Number(lastInsertRowid), req.userId)));
  });

  router.post('/feeds/:id/sync', async (req, res) => {
    const id = idParam(req);
    const feed = findFeed(id, req.userId);
    if (!feed.url) throw new HttpError(422, 'An imported file cannot be synced. Import it again to update it.');
    await sync(feed);
    res.json(toFeed(findFeed(id, req.userId)));
  });

  router.delete('/feeds/:id', (req, res) => {
    const { changes } = db.run('DELETE FROM feeds WHERE id = ? AND user_id = ?', idParam(req), req.userId);
    if (!changes) throw new HttpError(404, 'Calendar not found');
    res.status(204).end();
  });

  return router;
}
