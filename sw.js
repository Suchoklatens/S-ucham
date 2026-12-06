// słuch'am: keeps the app's own files on the phone so it opens without internet.
// Bump VERSION with every deploy, together with APP_VERSION in app.js, the ?v= after app.js in index.html and version.json.
const VERSION = '2026-12-06.41';
const CACHE = 'slucham-' + VERSION;
const FILES = ['./', 'index.html', 'app.js', 'theme.js', 'manifest.json', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'];
// The libraries in vendor/ change only when they are replaced, so they have a cache of their own that survives app updates.
// Change VENDOR when a file in vendor/ changes (together with tests/vendor.sha256).
const VENDOR = 'vendor-slucham-pdfjs6.5.438-fsrs6.0.1';
const VENDOR_FIRST = ['vendor/ts-fsrs/index.umd.js'];   // small, needed for every review session; the PDF reader comes with its first use
const isVendor = url => url.pathname.includes('/vendor/');

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))
      .then(() => caches.open(VENDOR))
      .then(v => Promise.all(VENDOR_FIRST.map(f => v.match(f).then(hit => hit || v.add(f)))).catch(() => {}))   // not worth failing the install for
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(async keys => {
      const old = keys.filter(k => k.startsWith('slucham-') && k !== CACHE);
      // versions up to .29 kept vendor/ in the versioned cache: move those files over instead of downloading them again
      try {
        const v = await caches.open(VENDOR);
        for (const k of old){
          const c = await caches.open(k);
          for (const req of await c.keys()){
            if (!isVendor(new URL(req.url)) || await v.match(req)) continue;
            const res = await c.match(req); if (res) await v.put(req, res);
          }
        }
      } catch {}
      await Promise.all(old.map(k => caches.delete(k)));
      await Promise.all(keys.filter(k => k.startsWith('vendor-slucham-') && k !== VENDOR).map(k => caches.delete(k)));
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // only the app's own files; Groq and everything else go straight to the network
  if (url.origin !== self.location.origin) return;
  // the version check must always ask the server
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/sw.js')) return;
  if (isVendor(url)){
    event.respondWith(caches.open(VENDOR).then(v => v.match(req, {ignoreSearch: true}).then(hit =>
      hit || fetch(req).then(res => { if (res.ok) v.put(req, res.clone()); return res; }))));
    return;
  }
  event.respondWith(
    caches.open(CACHE).then(cache =>
      cache.match(req, {ignoreSearch: true}).then(hit => {
        if (hit) return hit;
        if (req.mode === 'navigate') return cache.match('index.html').then(page => page || fetch(req));
        return fetch(req);
      })
    )
  );
});
