// The tracker and the model never change under the same name: cache first. Everything else: network first,
// and asked for anew each time: the browser keeps files for ten minutes by itself, and a new page with an old engine has sliders that do nothing.
const CACHE = 'nice-lips-1';
const FIXED = /\/vendor\/|\.task$/;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((k) => Promise.all(k.filter((n) => n.startsWith('nice-lips-') && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const get = () => fetch(e.request, FIXED.test(e.request.url) ? {} : { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  });
  e.respondWith(FIXED.test(e.request.url) ? caches.match(e.request).then((r) => r || get()) : get().catch(() => caches.match(e.request)));
});
