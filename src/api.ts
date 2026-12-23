// The screens talk in small REST-style calls; this file answers them with Supabase and Open-Meteo.
import { eventRange } from '../shared/insights.ts';
import type { CalendarEvent, Feed, Goal, Location, Note, Task, User, Weather } from '../shared/types.ts';
import type { Database } from './database.types.ts';
import { supabase } from './supabase.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Tables = Database['public']['Tables'];
type Body = Record<string, unknown>;
const STALE_MS = 15 * 60_000;
const FEED_COLUMNS = 'id, user_id, name, host, ics, last_synced_at, last_error';
const UNREACHABLE = 'Cannot reach the server. Check your connection.';

function fail(error: { message: string; code?: string }): never {
  if (/fetch|network/i.test(error.message)) throw new ApiError(0, UNREACHABLE);
  if (error.code === 'PGRST116') throw new ApiError(404, 'That item no longer exists');
  if (error.code === '23514') {
    throw new ApiError(422, error.message.startsWith('You can') ? error.message : 'Check the lengths and dates, then try again');
  }
  if (error.code === 'PGRST301' || error.code === '42501') throw new ApiError(401, 'Sign in to continue');
  throw new ApiError(500, error.message);
}
function unwrap<T>(result: { data: T; error: { message: string; code?: string } | null }): NonNullable<T> {
  if (result.error) fail(result.error);
  return result.data as NonNullable<T>;
}
/** The API returns at most 1000 rows per request, so read in pages. */
async function every<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>) {
  const rows: T[] = [];
  for (;;) {
    const batch = unwrap(await page(rows.length, rows.length + 999));
    rows.push(...batch);
    if (batch.length < 1000) return rows;
  }
}

async function userId() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new ApiError(401, 'Sign in to continue');
  return data.session.user;
}

const toTask = (r: Tables['tasks']['Row']): Task => ({
  id: r.id, title: r.title, notes: r.notes, priority: r.priority as Task['priority'], dueAt: r.due_at,
  remindAt: r.remind_at, remindedAt: r.reminded_at, completedAt: r.completed_at, createdAt: r.created_at,
});
const toGoal = (r: Tables['goals']['Row']): Goal => ({ id: r.id, date: r.date, title: r.title, done: r.done });
const toNote = (r: Tables['notes']['Row']): Note => ({
  id: r.id, kind: r.kind as Note['kind'], body: r.body, pinned: r.pinned, remindAt: r.remind_at,
  remindedAt: r.reminded_at, createdAt: r.created_at, updatedAt: r.updated_at,
});
const toEvent = (r: Tables['events']['Row']): CalendarEvent => ({
  id: `l${r.id}`, title: r.title, start: r.starts, end: r.ends, allDay: r.all_day,
  location: r.location, feedId: null, calendar: 'My calendar',
});

/** Renames the fields a screen sends to column names, leaving out the ones it did not send. */
function columns(body: Body) {
  const names: Record<string, string> = { dueAt: 'due_at', remindAt: 'remind_at', allDay: 'all_day', start: 'starts', end: 'ends' };
  const row: Body = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined) continue;
    if (key === 'completed') row.completed_at = value ? new Date().toISOString() : null;
    else if (key === 'reminded') row.reminded_at = new Date().toISOString();
    else row[names[key] ?? key] = key === 'title' || key === 'body' || key === 'location' ? String(value).trim() : value;
  }
  return row as never;
}

async function items(table: 'tasks' | 'goals' | 'notes', method: string, id: number | null, body: Body) {
  const map = { tasks: toTask, goals: toGoal, notes: toNote }[table] as (row: never) => unknown;
  const from = () => supabase.from(table as 'tasks');
  if (method === 'GET') {
    const rows = await every((a, b) => from().select('*').order('id', { ascending: table === 'goals' }).range(a, b));
    return rows.map((r) => map(r as never));
  }
  if (method === 'POST') return map(unwrap(await from().insert(columns(body)).select().single()) as never);
  if (method === 'PATCH') return map(unwrap(await from().update(columns(body)).eq('id', id!).select().single()) as never);
  unwrap(await from().delete().eq('id', id!));
}

async function server(body: Body) {
  const { error } = await supabase.functions.invoke('app', { body });
  if (!error) return;
  const response = (error as { context?: unknown }).context;
  if (response instanceof Response) {
    const data = await response.json().catch(() => null);
    throw new ApiError(response.status, data?.error ?? 'Something went wrong on the server');
  }
  throw new ApiError(0, UNREACHABLE);
}

async function readFeeds() {
  return unwrap(await supabase.from('feeds').select(FEED_COLUMNS).order('id'));
}

// The calendar parser is large, so it is only fetched once a calendar is actually connected.
const calendars = () => import('../shared/ics.ts');

async function listEvents(from: Date, to: Date): Promise<CalendarEvent[]> {
  let feeds = await readFeeds();
  const stale = feeds.filter((f) => f.host && (!f.last_synced_at || Date.now() - Date.parse(f.last_synced_at) > STALE_MS));
  if (stale.length) {
    // A failed refresh keeps the last good copy, so it must not hide the calendar.
    await Promise.allSettled(stale.map((f) => server({ action: 'syncFeed', id: f.id })));
    feeds = await readFeeds();
  }
  const local = await every((a, b) => supabase.from('events').select('*').order('id').range(a, b));
  const events = local.map(toEvent).filter((e) => {
    const [s, f] = eventRange(e);
    return s < to.getTime() && (f > from.getTime() || s >= from.getTime());
  });
  for (const feed of feeds) {
    const { expandCalendar } = await calendars();
    try {
      events.push(...expandCalendar(feed.ics, from, to, feed));
    } catch {
      // One malformed calendar must not hide all the others.
      await supabase.from('feeds').update({ last_error: 'Some events in this calendar could not be read' }).eq('id', feed.id);
    }
  }
  return events;
}

async function profile(): Promise<User> {
  const user = await userId();
  const r = unwrap(await supabase.from('profiles').select('*').eq('user_id', user.id).single());
  return {
    id: user.id, email: user.email ?? '', name: r.name, theme: r.theme as User['theme'], units: r.units as User['units'],
    location: r.location_name === null ? null : { name: r.location_name, latitude: r.latitude!, longitude: r.longitude! },
  };
}

async function getJson(url: URL) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.ok) return await res.json();
  } catch {
    // reported below
  }
  throw new ApiError(502, 'The weather service is not reachable right now');
}

async function weather(): Promise<Weather | null> {
  const user = await profile();
  if (!user.location) return null;
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: user.location.latitude.toFixed(2),
    longitude: user.location.longitude.toFixed(2),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
    temperature_unit: user.units,
    timezone: 'auto',
    forecast_days: '1',
  }).toString();
  const { current: c, daily: d } = await getJson(url);
  return {
    location: user.location.name, units: user.units, temperature: c.temperature_2m, feelsLike: c.apparent_temperature,
    code: c.weather_code, isDay: c.is_day === 1, high: d.temperature_2m_max[0], low: d.temperature_2m_min[0],
    rainChance: d.precipitation_probability_max[0] ?? 0, sunrise: d.sunrise[0], sunset: d.sunset[0],
  };
}

async function places(query: string): Promise<Location[]> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name: query, count: '6', language: 'en' }).toString();
  const data: { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] } = await getJson(url);
  return (data.results ?? []).map((p) => ({
    name: [p.name, p.admin1, p.country].filter(Boolean).join(', ').slice(0, 120),
    latitude: p.latitude,
    longitude: p.longitude,
  }));
}

function authFail(error: { message: string; status?: number }): never {
  const message = error.message;
  if (/invalid login/i.test(message)) throw new ApiError(401, 'Email or password is incorrect');
  if (/not confirmed/i.test(message)) throw new ApiError(401, 'Confirm your email first: open the link we sent you');
  // The database trigger that closes sign-up surfaces as this generic message.
  if (/database error|sign-up is closed|signups not allowed/i.test(message)) throw new ApiError(403, 'Sign-up is closed on this dashboard');
  if (/fetch|network/i.test(message)) throw new ApiError(0, UNREACHABLE);
  throw new ApiError(error.status ?? 400, message);
}

async function auth(action: string, body: Body) {
  const email = String(body.email ?? '').trim().toLowerCase();
  if (action === 'login') {
    const { error } = await supabase.auth.signInWithPassword({ email, password: String(body.password) });
    if (error) authFail(error);
    return profile();
  }
  if (action === 'register') {
    const { data, error } = await supabase.auth.signUp({
      email,
      password: String(body.password),
      options: { data: { name: String(body.name).trim() }, emailRedirectTo: location.origin + location.pathname },
    });
    if (error) authFail(error);
    // No session means the address has to be confirmed by email first.
    return data.session ? profile() : null;
  }
  if (action === 'password') {
    const user = await userId();
    const check = await supabase.auth.signInWithPassword({ email: user.email!, password: String(body.current) });
    if (check.error) throw new ApiError(403, 'Current password is incorrect');
    const { error } = await supabase.auth.updateUser({ password: String(body.next) });
    if (error) authFail(error);
    await supabase.auth.signOut({ scope: 'others' });
    return;
  }
  await supabase.auth.signOut({ scope: 'local' });
}

async function route(path: string, method: string, body: Body): Promise<unknown> {
  const url = new URL(path, 'http://app');
  const [, head, a, b] = url.pathname.split('/');

  if (head === 'auth') return a === 'config' ? { allowRegistration: true } : auth(a!, body);
  if (head === 'tasks' || head === 'goals' || head === 'notes') {
    await userId();
    return items(head, method, a ? Number(a) : null, body);
  }
  if (head === 'weather') return a === 'places' ? places(url.searchParams.get('q') ?? '') : weather();

  if (head === 'account') {
    if (a === 'export') {
      const account = await profile();
      const [tasks, goals, notes, events] = await Promise.all(
        (['tasks', 'goals', 'notes', 'events'] as const).map((t) =>
          every((x, y) => supabase.from(t as 'tasks').select('*').order('id').range(x, y))),
      );
      return { exportedAt: new Date().toISOString(), account, tasks, goals, notes, events };
    }
    if (method === 'DELETE') {
      await server({ action: 'deleteAccount', password: body.password });
      await supabase.auth.signOut({ scope: 'local' });
      return;
    }
    if (method === 'PATCH') {
      const patch = body as Partial<User>;
      const row: Tables['profiles']['Update'] = {};
      if (patch.name !== undefined) row.name = patch.name.trim();
      if (patch.theme !== undefined) row.theme = patch.theme;
      if (patch.units !== undefined) row.units = patch.units;
      if (patch.location !== undefined) {
        row.location_name = patch.location?.name ?? null;
        row.latitude = patch.location?.latitude ?? null;
        row.longitude = patch.location?.longitude ?? null;
      }
      unwrap(await supabase.from('profiles').update(row).eq('user_id', (await userId()).id));
    }
    return profile();
  }

  if (head === 'events' && a === 'feeds') {
    await userId();
    if (method === 'GET') {
      return (await readFeeds()).map((f): Feed => ({
        id: f.id, name: f.name, host: f.host, lastSyncedAt: f.last_synced_at, lastError: f.last_error,
      }));
    }
    if (b && url.pathname.endsWith('/sync')) return server({ action: 'syncFeed', id: Number(b) });
    if (method === 'DELETE') return void unwrap(await supabase.from('feeds').delete().eq('id', Number(b)));
    const name = String(body.name).trim();
    if (body.url) return server({ action: 'addFeed', name, url: body.url });
    const ics = String(body.ics);
    const { expandCalendar } = await calendars();
    try {
      expandCalendar(ics, new Date(0), new Date(1), { id: 0, name });
    } catch (err) {
      throw new ApiError(422, (err as Error).message);
    }
    return void unwrap(await supabase.from('feeds').insert({ name, ics }));
  }

  if (head === 'events') {
    await userId();
    if (method === 'GET') return listEvents(new Date(url.searchParams.get('from')!), new Date(url.searchParams.get('to')!));
    const id = Number(a);
    if (method === 'DELETE') return void unwrap(await supabase.from('events').delete().eq('id', id));
    const query = method === 'PUT'
      ? supabase.from('events').update(columns(body)).eq('id', id)
      : supabase.from('events').insert(columns(body));
    return toEvent(unwrap(await query.select().single()));
  }
  throw new ApiError(404, 'Not found');
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  return (await route(path, method, (body ?? {}) as Body)) as T;
}
