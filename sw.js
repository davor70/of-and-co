// OF & CO — Service Worker
// Verzija cache-a — promijeni broj kad deployaš novi kod
const CACHE_VERSION = 'ofco-v1';
const CACHE_STATIC = `${CACHE_VERSION}-static`;
const CACHE_IMAGES = `${CACHE_VERSION}-images`;

// Fajlovi koji se cachiraju odmah pri instalaciji
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/upitnik.html',
  '/hero.jpg',
  '/guide.jpg',
  '/privacy-policy.html',
  '/terms-of-use.html',
  '/cookie-policy.html',
  '/gdpr.html',
  '/manifest.json'
];

// ── INSTALL: precachiramo sve bitne stranice ──
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_STATIC).then(cache => {
      console.log('[SW] Predcachiranje statičnih fajlova...');
      // addAll može failati ako neka stranica nije dostupna (npr. legal pages)
      // Koristimo individualne add() da ne blokiraju instalaciju
      return Promise.allSettled(
        PRECACHE_URLS.map(url => cache.add(url).catch(err => {
          console.warn(`[SW] Nije moguće cachirati: ${url}`, err);
        }))
      );
    }).then(() => self.skipWaiting())
  );
});

// ── ACTIVATE: brišemo stare cacheove ──
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys
          .filter(key => key.startsWith('ofco-') && key !== CACHE_STATIC && key !== CACHE_IMAGES)
          .map(key => {
            console.log('[SW] Brišem stari cache:', key);
            return caches.delete(key);
          })
      );
    }).then(() => self.clients.claim())
  );
});

// ── FETCH: strategija po tipu sadržaja ──
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  // Preskoči non-GET zahtjeve (POST forme, Netlify submit)
  if (request.method !== 'GET') return;

  // Preskoči Cloudflare i vanjske skripte
  if (url.hostname !== self.location.hostname) return;

  // Slike: Cache First (brže učitavanje)
  if (/\.(jpe?g|png|gif|webp|svg|ico)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request, CACHE_IMAGES));
    return;
  }

  // HTML stranice: Network First (uvijek svježe, fallback na cache)
  if (request.headers.get('accept')?.includes('text/html') || url.pathname.endsWith('.html') || url.pathname === '/') {
    event.respondWith(networkFirst(request, CACHE_STATIC));
    return;
  }

  // Ostalo (CSS inline, fontovi iz iste domene): Stale While Revalidate
  event.respondWith(staleWhileRevalidate(request, CACHE_STATIC));
});

// ── STRATEGIJE ──

// Cache First — vraća iz cachea, ako nema — mreža
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

// Network First — pokušava mrežu, fallback na cache
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    // Fallback offline stranica
    const offlineFallback = await cache.match('/index.html');
    return offlineFallback || new Response(
      `<!DOCTYPE html><html lang="hr"><head><meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>OF & CO — Offline</title>
      <style>
        body { background:#2d1b3d; color:#f5e6fa; font-family:sans-serif;
          display:flex; flex-direction:column; align-items:center; justify-content:center;
          min-height:100vh; text-align:center; padding:2rem; }
        h1 { font-size:2rem; color:#e8b86d; margin-bottom:1rem; }
        p { opacity:0.7; max-width:340px; line-height:1.7; }
        a { color:#e8b86d; margin-top:2rem; display:inline-block; }
      </style></head><body>
      <h1>OF & CO</h1>
      <p>Trenutno si offline. Spoji se na internet i pokušaj ponovo.</p>
      <a href="/">Pokušaj ponovo →</a>
      </body></html>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

// Stale While Revalidate — vraća cache odmah, osvježava u pozadini
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const networkPromise = fetch(request).then(response => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  return cached || networkPromise;
}
