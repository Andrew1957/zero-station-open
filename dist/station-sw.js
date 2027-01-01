// Only the static game is kept offline. Never cache invites, WebSocket requests,
// sign-in pages, save files or data from another site.
const CACHE = 'zero-station-bd0159b5d32875203326d2fd7a9ae1892a9765db8c14ece7969c5db58131e396';
const home = new URL('./', self.registration.scope).href;
const files = ['station.webmanifest', 'station-180.png', 'station-192.png', 'station-512.png'].map(
  (file) => new URL(file, home).href
);
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const page = await fetch(home, { cache: 'no-store', redirect: 'error' });
      if (!page.ok || !page.headers.get('Content-Type')?.includes('text/html'))
        throw Error('Game unavailable');
      const data = await page.clone().text();
      if (
        !data.includes('<title>零号哨站') ||
        !data.includes('id="zero-payload"') ||
        !data.includes('id="zero-bootstrap"') ||
        !data.includes('</html>')
      )
        throw Error('Game page expected');
      const cache = await caches.open(CACHE);
      await cache.put(home, page);
      await cache.addAll(files);
      await self.skipWaiting();
    })()
  )
);
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('zero-station-') && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })()
  )
);
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (files.includes(req.url)) {
    event.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req)));
  } else if (req.mode === 'navigate' && (req.url === home || req.url === home + 'index.html')) {
    // The versioned install preloads the whole game. Do not wait for another
    // multi-megabyte download to start a cached game on a slow phone network.
    // A hard reload explicitly asks for the network and still works offline.
    event.respondWith(
      (async () => {
        const page = await (await caches.open(CACHE)).match(home);
        if (page && !['reload', 'no-cache', 'no-store'].includes(req.cache)) return page;
        try {
          const response = await fetch(req);
          if (!response.ok && page) return page;
          return response;
        } catch (error) {
          if (page) return page;
          throw error;
        }
      })()
    );
  }
});
