import { defineConfig } from '@playwright/test';
import { rmSync } from 'node:fs';

const database = 'test-results/e2e.db';
// Each run starts from an empty database. Workers re-read this file, so only the first load clears it.
if (!process.env.TEST_WORKER_INDEX) for (const suffix of ['', '-wal', '-shm']) rmSync(database + suffix, { force: true });

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/artifacts',
  workers: 1,
  // Uses an installed browser, so nothing is downloaded. Override with PW_CHANNEL=msedge.
  use: { baseURL: 'http://127.0.0.1:3199', channel: process.env.PW_CHANNEL || 'chrome', screenshot: 'only-on-failure' },
  webServer: {
    command: 'npm run build && node server/index.ts --production',
    url: 'http://127.0.0.1:3199',
    env: { PORT: '3199', DATABASE_PATH: database, COOKIE_SECURE: 'true' },
    timeout: 120_000,
  },
});
