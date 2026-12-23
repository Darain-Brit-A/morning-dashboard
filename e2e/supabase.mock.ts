// A small in-memory stand-in for Supabase (auth, REST and the edge function), so the browser
// tests never touch the real project. Access rules are enforced by the database, not here.
import type { BrowserContext, Route } from '@playwright/test';

export const SUPABASE_URL = 'http://supabase.test';
type Row = Record<string, unknown>;

export const db = {
  users: [] as { id: string; email: string; password: string }[],
  tables: { profiles: [], tasks: [], goals: [], notes: [], events: [], feeds: [] } as Record<string, Row[]>,
  nextId: 1,
};

const now = () => new Date().toISOString();
const defaults: Record<string, () => Row> = {
  tasks: () => ({ repeat: null, notes: '', priority: 'medium', due_at: null, remind_at: null, reminded_at: null, completed_at: null, created_at: now() }),
  goals: () => ({ done: false }),
  notes: () => ({ kind: 'note', pinned: false, remind_at: null, reminded_at: null, created_at: now(), updated_at: now() }),
  events: () => ({ all_day: false, location: '' }),
  feeds: () => ({ url: null, host: null, last_synced_at: null, last_error: null }),
};

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
};
const send = (route: Route, status: number, body?: unknown) =>
  route.fulfill({ status, headers: cors, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });

const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const publicUser = (u: { id: string; email: string }) => ({ id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated' });
function session(u: { id: string; email: string }) {
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: u.id, exp: expires_at })}.sig`;
  return { access_token, token_type: 'bearer', expires_in: 3600, expires_at, refresh_token: u.id, user: publicUser(u) };
}

async function handle(route: Route) {
  const request = route.request();
  const method = request.method();
  if (method === 'OPTIONS') return send(route, 204);
  const url = new URL(request.url());
  const body = request.postDataJSON() ?? {};
  const bearer = request.headers().authorization?.split('.')[1];
  const userId: string | undefined = bearer ? JSON.parse(Buffer.from(bearer, 'base64url').toString()).sub : undefined;
  const me = db.users.find((u) => u.id === userId);

  if (url.pathname === '/auth/v1/signup') {
    if (db.users.length) return send(route, 500, { code: 500, msg: 'Database error saving new user' });
    const user = { id: '11111111-1111-1111-1111-111111111111', email: body.email, password: body.password };
    db.users.push(user);
    db.tables.profiles!.push({ user_id: user.id, name: body.data.name, theme: 'system', units: 'celsius', location_name: null, latitude: null, longitude: null });
    return send(route, 200, session(user));
  }
  if (url.pathname === '/auth/v1/token') {
    // The refresh token is the user's id, so tests that move the clock stay signed in.
    const user = db.users.find((u) => (u.email === body.email && u.password === body.password) || u.id === body.refresh_token);
    return user ? send(route, 200, session(user)) : send(route, 400, { code: 400, msg: 'Invalid login credentials' });
  }
  if (url.pathname === '/auth/v1/recover') return send(route, 200, {});
  if (url.pathname === '/auth/v1/logout') return send(route, 204);
  if (url.pathname === '/auth/v1/user') {
    if (!me) return send(route, 401, { msg: 'no session' });
    if (method === 'PUT') me.password = body.password;
    return send(route, 200, publicUser(me));
  }
  if (!me) return send(route, 401, { code: '42501', message: 'permission denied' });

  if (url.pathname === '/functions/v1/app') {
    if (body.action === 'deleteAccount') {
      if (body.password !== me.password) return send(route, 422, { error: 'Password is incorrect' });
      db.users.length = 0;
      for (const rows of Object.values(db.tables)) rows.length = 0;
    }
    return send(route, 200, { ok: true });
  }

  const table = db.tables[url.pathname.replace('/rest/v1/', '')];
  if (!table) return send(route, 404, { message: 'unknown' });
  const name = url.pathname.replace('/rest/v1/', '');
  const filters = [...url.searchParams].filter(([, v]) => v.startsWith('eq.'));
  const present = [...url.searchParams].filter(([, v]) => v === 'not.is.null').map(([k]) => k);
  const matches = table.filter((r) => filters.every(([k, v]) => String(r[k]) === v.slice(3)) && present.every((k) => r[k] != null));
  const single = request.headers().accept?.includes('vnd.pgrst.object');
  const reply = (rows: Row[], status = 200) => {
    if (!single) return send(route, status, rows);
    return rows[0] ? send(route, status, rows[0]) : send(route, 406, { code: 'PGRST116', message: 'no rows' });
  };

  if (method === 'GET') {
    const rows = [...matches];
    if (url.searchParams.get('order')?.startsWith('id.desc')) rows.reverse();
    return reply(rows.slice(Number(url.searchParams.get('offset') ?? 0)));
  }
  if (method === 'POST') {
    const row = { id: db.nextId++, user_id: me.id, ...defaults[name]!(), ...body };
    table.push(row);
    return reply([row], 201);
  }
  if (method === 'PATCH') {
    for (const row of matches) Object.assign(row, body);
    return reply(matches);
  }
  for (const row of matches) table.splice(table.indexOf(row), 1);
  return send(route, 204);
}

export async function mockSupabase(context: BrowserContext) {
  await context.route(`${SUPABASE_URL}/**`, handle);
}
