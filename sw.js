const PREFIX = `weeklymoney:${self.registration.scope}:`;
const CACHE = PREFIX + 'restore-v12';
const FILES = ['./', './index.html', './style.css?v=restore12', './money.js?v=restore12', './app.js?v=restore12', './manifest.json?v=blue11', './icon.png?v=blue11', './icon-180.png?v=blue11', './icon-192.png?v=blue11', './icon-512.png?v=blue11', './icon-maskable-512.png?v=blue11'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(async r => {
      if (r.ok) {
        const copy = r.clone();
        e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {}));
      }
      return r;
    }).catch(async () => {
      const cache = await caches.open(CACHE);
      return await cache.match(e.request) || (e.request.mode === 'navigate' ? await cache.match('./index.html') : null) || Response.error();
    })
  );
});
