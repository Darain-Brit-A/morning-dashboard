// The only server code: the things a browser cannot do safely by itself.
//  - download a subscribed calendar (browsers are blocked from doing so by CORS)
//  - keep the calendar's secret address out of reach of the browser
//  - delete an account, after checking the password
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import ICAL from 'npm:ical.js@2.2.1';
import { checkFeedUrl, isPublicAddress, UserError } from './net.ts';

const ORIGINS = ['https://darain-brit-a.github.io', 'http://localhost:5173'];
const MAX_BYTES = 2 * 1024 * 1024;

const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function assertPublicHost(host: string) {
  const name = host.replace(/^\[|\]$/g, '');
  if (/^[\d.]+$|:/.test(name)) return; // IP literals were already checked
  const found = await Promise.allSettled([Deno.resolveDns(name, 'A'), Deno.resolveDns(name, 'AAAA')]);
  const addresses = found.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  if (!addresses.length) throw new UserError('Could not reach the calendar address');
  if (!addresses.every(isPublicAddress)) throw new UserError('That address is not a public host');
}

async function download(raw: string): Promise<string> {
  let target = checkFeedUrl(raw);
  const signal = AbortSignal.timeout(10_000);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(target.hostname);
    const res = await fetch(target, { redirect: 'manual', signal, headers: { accept: 'text/calendar' } });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      target = checkFeedUrl(new URL(location, target).href);
      continue;
    }
    if (res.status !== 200 || !res.body) {
      await res.body?.cancel();
      throw new UserError(`The calendar server answered with status ${res.status}`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new UserError('The calendar is larger than 2 MB');
      chunks.push(chunk);
    }
    const text = await new Blob(chunks as BlobPart[]).text();
    try {
      if (ICAL.parse(text)[0] !== 'vcalendar') throw new Error();
    } catch {
      throw new UserError('That is not a valid iCalendar (.ics) file');
    }
    return text;
  }
  throw new UserError('The calendar address redirects too many times');
}

async function handle(userId: string, email: string, body: Record<string, unknown>) {
  const now = new Date().toISOString();

  if (body.action === 'addFeed') {
    const name = String(body.name ?? '').trim();
    if (!name || name.length > 80) throw new UserError('Name this calendar (up to 80 characters)');
    const feedUrl = checkFeedUrl(String(body.url ?? '').slice(0, 2000));
    const ics = await download(feedUrl.href).catch((err) => {
      // A refused or timed-out connection is something the person can act on, not a server fault.
      throw err instanceof UserError ? err : new UserError('Could not reach the calendar address');
    });
    const { error } = await admin.from('feeds').insert({
      user_id: userId, name, url: feedUrl.href, host: feedUrl.hostname, ics, last_synced_at: now,
    });
    if (error) throw new UserError(error.code === '23514' ? error.message : 'Could not save the calendar');
    return;
  }

  if (body.action === 'syncFeed') {
    const { data: feed } = await admin.from('feeds').select('id, url').eq('id', Number(body.id)).eq('user_id', userId).maybeSingle();
    if (!feed?.url) throw new UserError('Calendar not found');
    try {
      const ics = await download(feed.url);
      await admin.from('feeds').update({ ics, last_synced_at: now, last_error: null }).eq('id', feed.id);
    } catch (err) {
      // Keep the last good copy and record why it is stale.
      const last_error = err instanceof UserError ? err.message : 'Sync failed';
      await admin.from('feeds').update({ last_synced_at: now, last_error }).eq('id', feed.id);
    }
    return;
  }

  if (body.action === 'deleteAccount') {
    const probe = createClient(url, anonKey, { auth: { persistSession: false } });
    const { error } = await probe.auth.signInWithPassword({ email, password: String(body.password ?? '') });
    if (error) throw new UserError('Password is incorrect');
    const removed = await admin.auth.admin.deleteUser(userId);
    if (removed.error) throw new Error(removed.error.message);
    return;
  }

  throw new UserError('Unknown request');
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0]!,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
    'Content-Type': 'application/json',
  };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });

  try {
    if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
    const token = req.headers.get('authorization')?.replace(/^Bearer /i, '') ?? '';
    const { data } = await admin.auth.getUser(token);
    if (!data.user?.email) return reply(401, { error: 'Sign in to continue' });
    await handle(data.user.id, data.user.email, await req.json());
    return reply(200, { ok: true });
  } catch (err) {
    if (err instanceof UserError) return reply(422, { error: err.message });
    console.error(err);
    return reply(500, { error: 'Something went wrong on the server' });
  }
});
