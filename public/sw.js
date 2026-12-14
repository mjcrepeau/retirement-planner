// Service worker: lets the installed app open offline. Everything the app
// needs is static and all data lives in localStorage, so a cached copy of the
// files is the whole app.
//
// - Pages are network-first, so a deploy shows up on the next open when
//   online; the cached page is the offline fallback.
// - Other files (hashed JS/CSS, fonts, icons) are served from the cache and
//   refreshed in the background.
// - The page posts the URLs it has already loaded (see registerServiceWorker),
//   so the first visit is cached too, not only the visits after the worker
//   takes control.
//
// Registered only in production builds. Bump CACHE to drop every cached file.

const CACHE = 'retirement-planner-v1';
const SCOPE = self.registration.scope;
// Every URL here is a static file with one response, but servers may still
// send `Vary: Origin`, which would make module scripts (sent with an Origin
// header) miss the copies cached without one.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(SCOPE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function inScope(url) {
  return url.startsWith(SCOPE);
}

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-urls') return;
  const urls = event.data.urls.filter(inScope);
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(urls.map((url) => cache.match(url, MATCH).then((hit) => hit || cache.add(url)).catch(() => {}))),
    ),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !inScope(request.url)) return;

  if (request.mode === 'navigate') {
    // Every page in scope is the same single-page app, cached under the scope URL.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put(SCOPE, copy)));
          }
          return response;
        })
        .catch(() => caches.match(SCOPE, MATCH).then((hit) => hit || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(request, MATCH).then((hit) => {
        const refresh = fetch(request).then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        });
        if (hit) {
          event.waitUntil(refresh.catch(() => {}));
          return hit;
        }
        return refresh;
      }),
    ),
  );
});
