const CACHE_NAME = 'breakpoint-static-v11';
const FONTS_CACHE_NAME = 'breakpoint-fonts-v4';
const ACTIVE_CACHES = new Set([CACHE_NAME, FONTS_CACHE_NAME]);

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const STATIC_DESTINATIONS = new Set([
  'script',
  'style',
  'image',
  'font',
  'manifest',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            fetch(new Request(url, { cache: 'reload' }))
              .then((response) => {
                if (response && response.ok) {
                  return cache.put(url, response);
                }
                return undefined;
              })
              .catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !ACTIVE_CACHES.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Cache-first for Google Fonts stylesheets and webfonts.
  if (
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com'
  ) {
    event.respondWith(
      caches.open(FONTS_CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request)
            .then((response) => {
              if (response && (response.ok || response.type === 'opaque')) {
                cache.put(request, response.clone());
              }
              return response;
            })
            .catch(() => cached || Response.error());
        }),
      ),
    );
    return;
  }

  // Only intercept same-origin requests beyond Google Fonts.
  if (url.origin !== self.location.origin) return;

  // Never cache API routes, Firebase auth handlers, the service worker itself, or Vite dev internals.
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/__/auth/') ||
    url.pathname.startsWith('/__/firebase/') ||
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/@vite/') ||
    url.pathname.startsWith('/@react-refresh') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/src/') ||
    url.searchParams.has('t') ||
    url.searchParams.has('import')
  ) {
    return;
  }

  // Network-first with offline app-shell fallback for page navigations.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put('/index.html', copy);
            });
          }
          return response;
        })
        .catch(() =>
          caches.open(CACHE_NAME).then((cache) =>
            cache
              .match('/index.html')
              .then((cached) => cached || cache.match('/'))
              .then(
                (fallback) =>
                  fallback ||
                  new Response(
                    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BreakPoint</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#050507;color:#fff;font-family:sans-serif;text-align:center;padding:24px;"><div><h1 style="margin:0 0 8px;">BreakPoint</h1><p style="margin:0;opacity:.8;">لا يوجد اتصال بالإنترنت حالياً. يرجى المحاولة مرة أخرى عند عودة الاتصال.</p></div></body></html>',
                    {
                      status: 503,
                      headers: { 'Content-Type': 'text/html; charset=utf-8' },
                    },
                  ),
              ),
          ),
        ),
    );
    return;
  }

  // Stale-while-revalidate for same-origin static assets.
  if (
    STATIC_DESTINATIONS.has(request.destination) ||
    /\.(?:js|css|png|svg|jpg|jpeg|webp|ico|woff2?|ttf|json|webmanifest)$/i.test(
      url.pathname,
    )
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((response) => {
              if (response && response.ok && response.type === 'basic') {
                cache.put(request, response.clone());
              }
              return response;
            })
            .catch(() => undefined);

          if (cached) {
            event.waitUntil(networkFetch);
            return cached;
          }

          return networkFetch.then((response) => response || Response.error());
        }),
      ),
    );
  }
});
