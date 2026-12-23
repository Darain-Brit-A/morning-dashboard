import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp, type Config } from '../server/app.ts';
import { openDatabase, type Database } from '../server/db.ts';

const dir = mkdtempSync(join(tmpdir(), 'md-test-'));
const dbPath = join(dir, 'test.db');
const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Remote sync\r\nDTSTART:20300107T090000Z\r\nDTEND:20300107T100000Z\r\nEND:VEVENT\r\nEND:VCALENDAR';
let feedFails = false;
const config: Config = {
  cookieSecure: false,
  allowRegistration: true,
  authLimit: 50,
  trustProxy: 0,
  fetchText: async () => { if (feedFails) throw new Error('offline'); return ics; },
  fetchJson: async (url) => url.hostname.startsWith('geocoding')
    ? { results: [{ name: 'Testville', latitude: 1, longitude: 2, country: 'Nowhere' }] }
    : {
        current: { temperature_2m: 21, apparent_temperature: 20, weather_code: 1, is_day: 1 },
        daily: { temperature_2m_max: [25], temperature_2m_min: [15], precipitation_probability_max: [10], sunrise: ['2030-01-07T06:00'], sunset: ['2030-01-07T18:00'] },
      },
};

let db: Database;
let server: Server;
let base = '';

async function start() {
  db = openDatabase(dbPath);
  server = createApp(db, config).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
}
async function stop() {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  db.close();
}

function client() {
  let cookie = '';
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(cookie && { cookie }), ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!;
    const textBody = await res.text();
    return { status: res.status, body: textBody ? JSON.parse(textBody) : null, setCookie: set, headers: res.headers };
  };
}

const alice = client();
const bob = client();
const credentials = { email: 'alice@example.test', password: 'correct-horse-battery' };

before(start);
after(async () => {
  await stop();
  rmSync(dir, { recursive: true, force: true });
});

describe('authentication', () => {
  it('protects data routes', async () => {
    for (const path of ['/account', '/tasks', '/goals', '/notes', '/events/feeds', '/weather']) {
      assert.equal((await alice('GET', path)).status, 401, path);
    }
  });
  it('validates sign-up', async () => {
    assert.equal((await alice('POST', '/auth/register', { ...credentials, name: 'A', password: 'short' })).status, 422);
    assert.equal((await alice('POST', '/auth/register', { ...credentials, name: ' ', email: 'no' })).status, 422);
  });
  it('registers with an httpOnly, SameSite cookie and security headers', async () => {
    const res = await alice('POST', '/auth/register', { ...credentials, name: 'Alice' });
    assert.equal(res.status, 201);
    assert.match(res.setCookie!, /HttpOnly/i);
    assert.match(res.setCookie!, /SameSite=Lax/i);
    assert.ok(res.headers.get('content-security-policy'));
    assert.equal(res.body.password_hash, undefined);
    assert.equal((await bob('POST', '/auth/register', { email: 'bob@example.test', password: 'another-long-password', name: 'Bob' })).status, 201);
  });
  it('rejects duplicates and bad passwords', async () => {
    assert.equal((await client()('POST', '/auth/register', { ...credentials, email: 'ALICE@example.test', name: 'A' })).status, 409);
    assert.equal((await client()('POST', '/auth/login', { ...credentials, password: 'wrong-password' })).status, 401);
    assert.equal((await client()('POST', '/auth/login', { ...credentials, email: 'nobody@example.test' })).status, 401);
  });
  it('signs out and back in', async () => {
    const temp = client();
    assert.equal((await temp('POST', '/auth/login', credentials)).status, 200);
    assert.equal((await temp('GET', '/account')).status, 200);
    assert.equal((await temp('POST', '/auth/logout')).status, 204);
    assert.equal((await temp('GET', '/account')).status, 401);
  });
  it('blocks cross-site writes', async () => {
    assert.equal((await alice('POST', '/tasks', { title: 'x' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  });
  it('answers malformed JSON without a stack trace', async () => {
    const res = await alice('POST', '/tasks', '{oops');
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body), ['error']);
  });
});

describe('tasks, goals and notes', () => {
  let taskId = 0;
  it('creates, completes, edits and keeps users apart', async () => {
    const created = await alice('POST', '/tasks', { title: '  Write report  ', priority: 'high', dueAt: '2030-01-07T17:00:00+02:00' });
    assert.equal(created.status, 201);
    assert.equal(created.body.title, 'Write report');
    assert.equal(created.body.dueAt, '2030-01-07T15:00:00.000Z');
    taskId = created.body.id;
    const done = await alice('PATCH', `/tasks/${taskId}`, { completed: true });
    assert.ok(done.body.completedAt);
    assert.equal((await alice('PATCH', `/tasks/${taskId}`, { completed: false })).body.completedAt, null);
    assert.deepEqual((await bob('GET', '/tasks')).body, []);
    assert.equal((await bob('PATCH', `/tasks/${taskId}`, { title: 'mine' })).status, 404);
    assert.equal((await bob('DELETE', `/tasks/${taskId}`)).status, 404);
  });
  it('rejects invalid input', async () => {
    for (const body of [{ title: '   ' }, { title: 'a', priority: 'urgent' }, { title: 'a', dueAt: 'tomorrow' }, { title: 'x'.repeat(201) }, {}]) {
      assert.equal((await alice('POST', '/tasks', body)).status, 422, JSON.stringify(body).slice(0, 40));
    }
    assert.equal((await alice('PATCH', '/tasks/abc', {})).status, 404);
  });
  it('re-arms a reminder when it moves', async () => {
    await alice('PATCH', `/tasks/${taskId}`, { remindAt: '2030-01-07T08:00:00Z' });
    assert.ok((await alice('PATCH', `/tasks/${taskId}`, { reminded: true })).body.remindedAt);
    assert.equal((await alice('PATCH', `/tasks/${taskId}`, { remindAt: '2030-01-08T08:00:00Z' })).body.remindedAt, null);
  });
  it('stores SQL-like text literally', async () => {
    const title = "'); DROP TABLE tasks; --";
    assert.equal((await alice('POST', '/goals', { title, date: '2030-01-07' })).body.title, title);
    assert.equal((await alice('GET', '/tasks')).status, 200);
  });
  it('handles notes', async () => {
    const note = await alice('POST', '/notes', { body: 'Idea', kind: 'idea' });
    assert.equal(note.status, 201);
    assert.equal((await alice('PATCH', `/notes/${note.body.id}`, { pinned: true })).body.pinned, true);
    assert.equal((await alice('POST', '/notes', { body: '' })).status, 422);
    assert.equal((await bob('DELETE', `/notes/${note.body.id}`)).status, 404);
  });
});

describe('calendar', () => {
  const range = '/events?from=2030-01-07T00:00:00Z&to=2030-01-08T00:00:00Z';
  it('creates, updates and validates events', async () => {
    const e = { title: 'Review', allDay: false, start: '2030-01-07T09:30:00Z', end: '2030-01-07T10:30:00Z' };
    const created = await alice('POST', '/events', e);
    assert.equal(created.status, 201);
    assert.equal((await alice('PUT', `/events/${created.body.id.slice(1)}`, { ...e, title: 'Design review' })).body.title, 'Design review');
    assert.equal((await alice('POST', '/events', { ...e, end: '2030-01-07T08:00:00Z' })).status, 422);
    assert.equal((await alice('POST', '/events', { title: 'x', allDay: true, start: '2030-01-07', end: '2030-01-07' })).status, 422);
    assert.equal((await alice('GET', range)).body.length, 1);
    assert.deepEqual((await bob('GET', range)).body, []);
    assert.equal((await alice('GET', '/events?from=2030-01-01T00:00:00Z&to=2031-01-01T00:00:00Z')).status, 422);
  });
  it('connects a calendar without echoing its secret address', async () => {
    const res = await alice('POST', '/events/feeds', { name: 'Work', url: 'webcal://calendar.example.com/secret-token.ics' });
    assert.equal(res.status, 201);
    assert.equal(res.body.host, 'calendar.example.com');
    assert.ok(!JSON.stringify(res.body).includes('secret-token'));
    assert.equal((await alice('GET', range)).body.length, 2);
  });
  it('keeps the last good copy when a sync fails', async () => {
    const [feed] = (await alice('GET', '/events/feeds')).body;
    feedFails = true;
    const synced = await alice('POST', `/events/feeds/${feed.id}/sync`);
    feedFails = false;
    assert.equal(synced.body.lastError, 'Sync failed');
    assert.equal((await alice('GET', range)).body.length, 2);
    assert.equal((await bob('DELETE', `/events/feeds/${feed.id}`)).status, 404);
  });
  it('still shows other events when one calendar is malformed', async () => {
    const broken = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:b\r\nDTSTART:nonsense\r\nEND:VEVENT\r\nEND:VCALENDAR';
    const added = await alice('POST', '/events/feeds', { name: 'Broken', ics: broken });
    const res = await alice('GET', range);
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 2);
    if (added.status === 201) await alice('DELETE', `/events/feeds/${added.body.id}`);
  });
  it('imports files and rejects junk and private addresses', async () => {
    assert.equal((await alice('POST', '/events/feeds', { name: 'File', ics })).status, 201);
    assert.equal((await alice('POST', '/events/feeds', { name: 'Bad', ics: 'hello' })).status, 422);
    assert.equal((await alice('POST', '/events/feeds', { name: 'Bad', url: 'https://127.0.0.1/x.ics' })).status, 422);
    assert.equal((await alice('POST', '/events/feeds', { name: 'Bad' })).status, 422);
  });
});

describe('weather and settings', () => {
  it('is empty until a location is chosen, then reports', async () => {
    assert.equal((await alice('GET', '/weather')).body, null);
    const [place] = (await alice('GET', '/weather/places?q=test')).body;
    assert.equal(place.name, 'Testville, Nowhere');
    assert.equal((await alice('PATCH', '/account', { location: place, theme: 'dark' })).body.theme, 'dark');
    assert.equal((await alice('GET', '/weather')).body.temperature, 21);
    assert.equal((await alice('PATCH', '/account', { location: { name: 'x', latitude: 99, longitude: 0 } })).status, 422);
  });
  it('exports only the signed-in user’s data, without secrets', async () => {
    const res = await alice('GET', '/account/export');
    assert.equal(res.status, 200);
    assert.ok(res.body.tasks.length >= 1);
    assert.ok(!JSON.stringify(res.body).includes('password'));
  });
});

describe('password change', () => {
  it('requires the current password and signs out other devices', async () => {
    const other = client();
    await other('POST', '/auth/login', credentials);
    const next = 'a-brand-new-password';
    assert.equal((await alice('POST', '/auth/password', { current: 'wrong-password', next })).status, 403);
    assert.equal((await alice('POST', '/auth/password', { current: credentials.password, next: 'short' })).status, 422);
    assert.equal((await alice('POST', '/auth/password', { current: credentials.password, next })).status, 204);
    assert.equal((await other('GET', '/account')).status, 401);
    assert.equal((await alice('GET', '/account')).status, 200);
    assert.equal((await client()('POST', '/auth/login', credentials)).status, 401);
    credentials.password = next;
  });
  it('refuses large bodies before sign-in', async () => {
    assert.equal((await client()('POST', '/events/feeds', { name: 'x', ics: 'a'.repeat(100_000) })).status, 401);
    assert.equal((await client()('POST', '/auth/login', { email: 'a'.repeat(100_000) })).status, 413);
  });
});

describe('persistence and deletion', () => {
  it('keeps data and sessions across a restart', async () => {
    const before = (await alice('GET', '/tasks')).body;
    await stop();
    await start();
    const after = await alice('GET', '/tasks');
    assert.equal(after.status, 200);
    assert.deepEqual(after.body, before);
  });
  it('deletes an account and everything in it', async () => {
    assert.equal((await alice('DELETE', '/account', { password: 'wrong-one' })).status, 403);
    assert.equal((await alice('DELETE', '/account', { password: credentials.password })).status, 204);
    assert.equal((await alice('GET', '/tasks')).status, 401);
    for (const table of ['tasks', 'goals', 'notes', 'events', 'feeds']) {
      assert.equal(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n, 0, table);
    }
  });
  it('limits repeated failed sign-ins', async () => {
    const attacker = client();
    let status = 0;
    for (let i = 0; i < 60 && status !== 429; i++) status = (await attacker('POST', '/auth/login', { email: 'bob@example.test', password: 'guess-guess' })).status;
    assert.equal(status, 429);
  });
});
