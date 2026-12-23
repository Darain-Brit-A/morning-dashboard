import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { User } from '../shared/types.ts';
import type { Config } from './app.ts';
import type { Database } from './db.ts';
import { HttpError, parse, text } from './lib/http.ts';

const SESSION_DAYS = 30;
const COOKIE = 'md_session';

declare module 'express-serve-static-core' {
  interface Request { userId: number }
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':');
  const expected = Buffer.from(key!, 'hex');
  return timingSafeEqual(await derive(password, Buffer.from(salt!, 'hex')), expected);
}

const sha = (token: string) => createHash('sha256').update(token).digest('hex');

function readToken(req: Request): string | undefined {
  return req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

export function loadUser(db: Database, id: number): User {
  const r = db.get<Record<string, never>>('SELECT * FROM users WHERE id = ?', id) as unknown as {
    id: number; email: string; name: string; theme: User['theme']; units: User['units'];
    location_name: string | null; latitude: number | null; longitude: number | null;
  };
  return {
    id: r.id, email: r.email, name: r.name, theme: r.theme, units: r.units,
    location: r.location_name === null ? null : { name: r.location_name, latitude: r.latitude!, longitude: r.longitude! },
  };
}

export function requireUser(db: Database): RequestHandler {
  return (req, _res, next) => {
    const token = readToken(req);
    const session = token
      ? db.get<{ user_id: number }>('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?', sha(token), new Date().toISOString())
      : undefined;
    if (!session) return next(new HttpError(401, 'Sign in to continue'));
    req.userId = session.user_id;
    next();
  };
}

export function authRouter(db: Database, config: Config) {
  const router = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: config.authLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
  });
  const cookie = { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/' } as const;

  function startSession(res: Response, userId: number) {
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
    db.run('DELETE FROM sessions WHERE expires_at <= ?', new Date().toISOString());
    db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha(token), userId, expires.toISOString());
    res.cookie(COOKIE, token, { ...cookie, expires });
  }

  const credentials = z.object({
    email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(254)),
    password: z.string().min(1, 'Required').max(200),
  });

  router.get('/config', (_req, res) => {
    res.json({ allowRegistration: config.allowRegistration });
  });

  router.post('/register', limiter, async (req, res) => {
    if (!config.allowRegistration) throw new HttpError(403, 'Sign-up is turned off on this server');
    const body = parse(
      credentials.extend({ name: text(80), password: z.string().min(10, 'Use at least 10 characters').max(200) }),
      req.body,
    );
    const hash = await hashPassword(body.password);
    if (db.get('SELECT 1 FROM users WHERE email = ?', body.email)) throw new HttpError(409, 'An account with that email already exists');
    const { lastInsertRowid } = db.run(
      'INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)',
      body.email, body.name, hash, new Date().toISOString(),
    );
    startSession(res, Number(lastInsertRowid));
    res.status(201).json(loadUser(db, Number(lastInsertRowid)));
  });

  // Compared against when the email is unknown, so both failures take the same time.
  const decoy = hashPassword(randomBytes(16).toString('hex'));

  router.post('/login', limiter, async (req, res) => {
    const body = parse(credentials, req.body);
    const user = db.get<{ id: number; password_hash: string }>('SELECT id, password_hash FROM users WHERE email = ?', body.email);
    const ok = await verifyPassword(body.password, user?.password_hash ?? (await decoy));
    if (!user || !ok) throw new HttpError(401, 'Email or password is incorrect');
    startSession(res, user.id);
    res.json(loadUser(db, user.id));
  });

  router.post('/password', limiter, requireUser(db), async (req, res) => {
    const body = parse(
      z.object({ current: z.string().min(1, 'Required').max(200), next: z.string().min(10, 'Use at least 10 characters').max(200) }),
      req.body,
    );
    const user = db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', req.userId)!;
    if (!(await verifyPassword(body.current, user.password_hash))) throw new HttpError(403, 'Current password is incorrect');
    db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(body.next), req.userId);
    // Sign out everywhere else, and give this browser a fresh session.
    db.run('DELETE FROM sessions WHERE user_id = ?', req.userId);
    startSession(res, req.userId);
    res.status(204).end();
  });

  router.post('/logout', (req, res) => {
    const token = readToken(req);
    if (token) db.run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
    res.clearCookie(COOKIE, cookie);
    res.status(204).end();
  });

  return router;
}
