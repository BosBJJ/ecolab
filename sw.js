// Offline support. Serves the saved copy right away and refreshes it in the background,
// so a change you publish appears the next time the app is opened.
const PREFIX = 'ecojj-', CACHE = PREFIX + 'v21';
const FILES = ['./', 'styles.css', 'app.js', 'core.js', 'vendor/qrcode.js', 'vendor/jsQR.js', 'ecological_jiu_jitsu_games.json', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));

// Other projects on the same github.io address share this cache storage, so only remove our own.
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.cache === 'no-store' || !r.url.startsWith(self.registration.scope)) return;
  const key = r.mode === 'navigate' ? self.registration.scope : r.url;
  const fresh = fetch(key, { cache: 'no-cache' }).then(async res => {
    // A games file with a typo in it must not replace the working copy.
    const good = res.ok && (!key.endsWith('.json') || await res.clone().text().then(t => { JSON.parse(t.replace(/^\uFEFF/, '')); return true; }).catch(() => false));
    if (good) await (await caches.open(CACHE)).put(key, res.clone());
    return res;
  });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.open(CACHE).then(c => c.match(key)).then(hit => hit || fresh));
});
