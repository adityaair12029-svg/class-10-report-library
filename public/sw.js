const CACHE_NAME = 'c10-reports-v1';
const APP_SHELL = [
  '/',
  '/index.html',
  '/report.html',
  '/assets/report.css',
  '/assets/report.js',
  '/assets/cloud-sync.js',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache uploads, jobs, PDF streams, or dynamic Firebase auth routes
  if (
    url.pathname.startsWith('/api/uploads') ||
    url.pathname.startsWith('/api/check-paper') ||
    url.pathname.startsWith('/api/chat') ||
    url.pathname.startsWith('/api/translate-solution') ||
    url.pathname.startsWith('/firebase-applet-config.json')
  ) {
    return;
  }

  // Network-first for reports JSON & HTML pages so live scores stay fresh
  if (url.pathname.startsWith('/api/reports') || url.pathname.startsWith('/api/shared') || req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((m) => m || caches.match('/index.html')))
    );
    return;
  }

  // Stale-while-revalidate for static CSS/JS/icons/fonts
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
