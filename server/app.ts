import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { join } from 'node:path';
import { authRouter, requireUser } from './auth.ts';
import type { Database } from './db.ts';
import { HttpError } from './lib/http.ts';
import { accountRouter } from './routes/account.ts';
import { eventsRouter } from './routes/events.ts';
import { goalsRouter } from './routes/goals.ts';
import { notesRouter } from './routes/notes.ts';
import { tasksRouter } from './routes/tasks.ts';
import { weatherRouter, type JsonFetcher } from './routes/weather.ts';

export interface Config {
  cookieSecure: boolean;
  allowRegistration: boolean;
  authLimit: number;
  trustProxy: number;
  staticDir?: string;
  fetchText?: (url: string) => Promise<string>;
  fetchJson?: JsonFetcher;
}

export function createApp(db: Database, config: Config) {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: config.cookieSecure ? [] : null } },
  }));
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    next();
  });

  const api = express.Router();
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // CSRF defence on top of SameSite cookies: browsers label cross-site requests.
    const site = req.headers['sec-fetch-site'];
    if (req.method !== 'GET' && site && site !== 'same-origin' && site !== 'none') {
      return next(new HttpError(403, 'Cross-site request blocked'));
    }
    next();
  });
  // Calendar files are the only large payload, and only signed-in users may send one.
  const small = express.json({ limit: '32kb' });
  api.use((req, res, next) => (/^\/events\/feeds/i.test(req.path) ? next() : small(req, res, next)));
  api.use('/auth', authRouter(db, config));
  api.use(requireUser(db));
  api.use('/events/feeds', express.json({ limit: '3mb' }));
  api.use('/account', accountRouter(db));
  api.use('/tasks', tasksRouter(db));
  api.use('/goals', goalsRouter(db));
  api.use('/notes', notesRouter(db));
  api.use('/events', eventsRouter(db, config.fetchText));
  api.use('/weather', weatherRouter(db, config.fetchJson));
  api.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
  app.use('/api', api);

  if (config.staticDir) {
    // Built assets have a content hash in their name, so they can be cached for good.
    app.use('/assets', express.static(join(config.staticDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(config.staticDir));
    app.get('/{*path}', (_req, res) => res.sendFile(join(config.staticDir!, 'index.html')));
  }

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status: number = err instanceof HttpError ? err.status : (err.status ?? 500);
    if (status >= 500 && !(err instanceof HttpError)) console.error(err);
    const message =
      err instanceof HttpError ? err.message
      : status === 413 ? 'That is too large to upload'
      : status < 500 ? 'The request could not be read'
      : 'Something went wrong on the server';
    res.status(status).json({ error: message });
  };
  app.use(onError);
  return app;
}
