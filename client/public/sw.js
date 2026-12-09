const CACHE_VERSION = 'astra-pwa-v4';
const MAX_RUNTIME_CACHE_ENTRIES = 40;
const NAV_NETWORK_TIMEOUT_MS = 4500;

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './pwa-icon.svg'
];

async function trimRuntimeCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_RUNTIME_CACHE_ENTRIES) return;
    const excess = keys.length - MAX_RUNTIME_CACHE_ENTRIES;
    for (let i = 0; i < excess; i++) {
      const req = keys[i];
      const url = new URL(req.url);
      // Never evict core app shell files
      if (url.pathname === '/' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('.webmanifest')) {
        continue;
      }
      await cache.delete(req);
    }
  } catch {}
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Strict zero-cache policy for APIs, signaling sockets, and external cross-origin requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/') || url.pathname.includes('/socket.io')) return;

  // Navigation HTML: Network-first with a 2s stall timeout fallback to cached app shell
  // Prevents stalled/throttled mobile connections from blocking startup while updating cache cleanly
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), NAV_NETWORK_TIMEOUT_MS);

      const networkPromise = fetch(request, { signal: controller.signal })
        .then((response) => {
          clearTimeout(timeoutId);
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => {
          clearTimeout(timeoutId);
          return null;
        });

      const cachedShell = await caches.match('./index.html');
      const netRes = await networkPromise;
      if (netRes) return netRes;
      if (cachedShell) return cachedShell;

      // First visit without cache & slow network: fall back to normal fetch
      return fetch(request);
    })());
    return;
  }

  // Static Vite hashed assets (/assets/*) and local icons: Cache-first with bounded cache cleanup
  const isStaticAsset =
    url.pathname.includes('/assets/') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.webmanifest');

  if (isStaticAsset) {
    const expectsScriptOrStyle = url.pathname.endsWith('.js') || url.pathname.endsWith('.css');
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          const contentType = response?.headers?.get('content-type') || '';
          const isHtmlMismatch = expectsScriptOrStyle && contentType.includes('text/html');
          if (response && response.status === 200 && response.type === 'basic' && !isHtmlMismatch) {
            const copy = response.clone();
            caches.open(CACHE_VERSION)
              .then(async (cache) => {
                await cache.put(request, copy);
                await trimRuntimeCache(cache);
              })
              .catch(() => {});
          }
          return response;
        });
      })
    );
  }
});
