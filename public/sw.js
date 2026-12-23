// Keeps a copy of the app's own files so it opens without a connection.
// Data is never cached: requests to Supabase and the weather service go straight to the network.
const CACHE = 'morning-v1';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const page = await fetch('./', { cache: 'no-cache' });
    const files = [...(await page.clone().text()).matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
    await cache.put('./', page);
    await cache.addAll(files);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Pages are all stored as one entry, so a sign-in code in the address is never kept.
    const key = request.mode === 'navigate' ? './' : request;
    // Built files have the content's hash in their name, so a cached copy is never out of date.
    if (url.pathname.includes('/assets/')) {
      const hit = await cache.match(key, { ignoreVary: true });
      if (hit) return hit;
    }
    try {
      const response = await fetch(request);
      if (response.ok) {
        await cache.put(key, response.clone());
        const keys = await cache.keys();
        // Old builds would otherwise pile up.
        await Promise.all(keys.slice(0, -80).map((old) => cache.delete(old)));
      }
      return response;
    } catch (error) {
      const hit = await cache.match(key, { ignoreVary: true });
      if (hit) return hit;
      throw error;
    }
  })());
});
