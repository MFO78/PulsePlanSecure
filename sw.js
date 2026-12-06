const CACHE_NAME = 'pulseplan-v10.0.0-secure-icons-845e774d';
const ASSETS = [
  './',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './vendor/jspdf.umd.min.js',
  './vendor/jspdf.plugin.autotable.min.js'
];
const scopeUrl = new URL(self.registration.scope);
const CANONICAL_SHELL_URL = new URL('./', scopeUrl).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS.map(asset => new Request(new URL(asset, scopeUrl), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('pulseplan-') && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== scopeUrl.origin || !url.pathname.startsWith(scopeUrl.pathname)) return;
  const isNav = event.request.mode === 'navigate';
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(isNav ? new Request(event.request, { cache: 'no-cache' }) : event.request);
      if (response.ok) {
        const copy = response.clone();
        const cacheKey = isNav ? CANONICAL_SHELL_URL : event.request;
        event.waitUntil(cache.put(cacheKey, copy).catch(() => {}));
        return response;
      }
      const cached = isNav
        ? ((await cache.match(CANONICAL_SHELL_URL, { ignoreSearch: true })) || (await cache.match(event.request, { ignoreSearch: true })))
        : (await cache.match(event.request));
      return cached || response;
    } catch {
      if (isNav) {
        const shell = (await cache.match(CANONICAL_SHELL_URL, { ignoreSearch: true }))
          || (await cache.match(new URL('./index.html', scopeUrl).href, { ignoreSearch: true }));
        if (shell) return shell;
      } else {
        const cached = await cache.match(event.request);
        if (cached) return cached;
      }
      return Response.error();
    }
  })());
});
