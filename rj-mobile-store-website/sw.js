/* RJ Mobile Store service worker */
const CACHE = 'rj-mobile-store-v65';
const CORE = ['/', '/index.html', '/manifest.webmanifest',
  '/logo.svg', '/logo.png', '/assets/banner-djw-m4-ultra.jpg', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/tips/', '/privacy/', '/about/', '/contact/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache the APK download, Admin API or Admin Panel (always live)
  if (url.pathname.endsWith('.apk')) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;

  if (req.mode === 'navigate') {
    // Network-first for pages, offline fallback to cached index
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (url.pathname === '/' || url.pathname === '/index.html') {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Cache-first for same-origin static assets, fill cache on miss
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});

/* Owner notification: naya order / repair request / staff entry.
   Sirf Owner ke phone par aata hai, customer ko kabhi nahi. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  const title = data.title || '🔔 RJ Mobile Store';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'नयी जानकारी आई है, Admin Panel देखिए।',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || 'rj-owner',
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: data.url || '/admin/?tab=orders' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) ||
    '/admin/?tab=orders';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((list) => {
        for (const client of list) {
          try {
            const u = new URL(client.url);
            if (u.origin === self.location.origin &&
                u.pathname.startsWith('/admin')) {
              client.navigate(target);
              return client.focus();
            }
          } catch (e) { /* agla dekho */ }
        }
        return clients.openWindow(target);
      })
  );
});
