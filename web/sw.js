'use strict';
// ORBIT_VERSION and ORBIT_FILES are supplied by web/package.mjs.
const prefix = 'orbit-static:' + self.registration.scope + ':';
const bucket = prefix + ORBIT_VERSION;
const base = new URL(self.registration.scope);
const files = new Map(ORBIT_FILES.map(([file,hash]) => [new URL(file,base).href, hash]));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(bucket);
    try {
      await cache.addAll([...files].map(([url,integrity]) => new Request(url, {cache:'reload',integrity})));
    } catch (error) {
      await caches.delete(bucket);
      throw error;
    }
    // Activate a complete update even when the previous tab's dedicated
    // worker has not shut down yet. Never navigate or interrupt a running game.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== bucket) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  if (url.pathname === base.pathname) url.pathname += 'index.html';
  url.search = '';
  url.hash = '';
  if (!files.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(bucket);
    return await cache.match(url.href) || fetch(event.request);
  })());
});
