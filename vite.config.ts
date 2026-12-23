import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/** GitHub Pages cannot send headers, so the content security policy ships inside the built page. */
const csp = (supabaseUrl: string): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    injectTo: 'head-prepend',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: [
        "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self' data:",
        `connect-src 'self' ${supabaseUrl} https://api.open-meteo.com https://geocoding-api.open-meteo.com`,
        "object-src 'none'", "base-uri 'self'", "form-action 'self'",
      ].join('; '),
    },
  }],
});

export default defineConfig(({ mode }) => ({
  // Relative paths, so the build works at any address, including a GitHub Pages sub-folder.
  base: './',
  plugins: [react(), csp(loadEnv(mode, '.').VITE_SUPABASE_URL || 'https://kxlwalhhadohghefdaol.supabase.co')],
}));
