// MorionMarket Service Worker — offline shell caching without touching live API or APK downloads.
const CACHE_NAME = 'mm-shell-v3';

const SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/pwa-192x192.png',
  '/icons/pwa-512x512.png',
  '/icons/pwa-maskable-512x512.png',
  '/icons/apple-touch-icon.png',
  '/styles.css?v=7',
  '/trust.css?v=1',
  '/shop.css?v=3',
  '/design.css?v=4',
  '/phone.css?v=1',
  '/digital.css?v=5',
  '/services.css?v=3',
  '/jobs.css?v=1',
  '/config.js?v=1',
  '/data.js?v=12',
  '/db.js?v=12',
  '/verify.js?v=9',
  '/maps.js?v=1',
  '/products.js?v=5',
  '/digital.js?v=7',
  '/services.js?v=8',
  '/jobs.js?v=6',
  '/jobs-admin.js?v=7',
  '/app.js?v=23',
  '/portals.js?v=9',
  '/admin.js?v=18',
  '/phone.js?v=1',
  '/motion.js?v=4',
  '/pwa.js?v=2'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(SHELL_URLS.map(url => cache.add(url)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/downloads/') || url.pathname.startsWith('/.well-known/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put('/index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('/index.html').then(m => m || caches.match('/')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(cached => {
      const net = fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
