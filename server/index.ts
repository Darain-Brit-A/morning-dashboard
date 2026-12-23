import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';

const env = process.env;
const production = process.argv.includes('--production');
const root = resolve(import.meta.dirname, '..');
const staticDir = resolve(root, 'dist');
if (production && !existsSync(staticDir)) {
  console.error('No build found. Run "npm run build" first.');
  process.exit(1);
}

const db = openDatabase(resolve(root, env.DATABASE_PATH || 'data/dashboard.db'));
const app = createApp(db, {
  cookieSecure: production && env.COOKIE_SECURE !== 'false',
  allowRegistration: env.ALLOW_REGISTRATION !== 'false',
  authLimit: 10,
  trustProxy: Number(env.TRUST_PROXY) || 0,
  staticDir: production ? staticDir : undefined,
});

const port = Number(env.PORT) || 3001;
const host = env.HOST || '127.0.0.1';
const server = app.listen(port, host, (err) => {
  if (err) throw err;
  console.log(`Morning Dashboard ${production ? '' : 'API '}listening on http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => { db.close(); process.exit(0); });
    server.closeAllConnections();
  });
}
