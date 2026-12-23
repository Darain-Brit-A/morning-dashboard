import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/artifacts',
  workers: 1,
  // Uses an installed browser, so nothing is downloaded. Override with PW_CHANNEL=msedge.
  use: { baseURL: 'http://127.0.0.1:3199', channel: process.env.PW_CHANNEL || 'chrome', screenshot: 'only-on-failure', serviceWorkers: 'block' },
  webServer: {
    // Built into its own folder against a fake Supabase address, so the real project is never touched.
    command: 'npx vite build --outDir test-results/site && npx vite preview --outDir test-results/site --host 127.0.0.1 --port 3199 --strictPort',
    url: 'http://127.0.0.1:3199',
    env: { VITE_SUPABASE_URL: 'http://supabase.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'test-key' },
    timeout: 120_000,
  },
});
