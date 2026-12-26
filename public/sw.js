/**
 * IRSW App-Shell Service Worker
 *
 * Scope: Static app-shell assets only (HTML, JS, CSS, manifest, icons).
 * Live data (Firebase, Firestore, Auth, Functions, Storage, /api/*) is always
 * fetched directly from the network and never queued or cached here.
 */

const CACHE_NAME = 'irsw-app-shell-v1';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/pwa-icon.svg',
  '/pwa-icon-maskable.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-192x192.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const BYPASSED_HOST_SUFFIXES = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseio.com',
  'firebasestorage.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'cloudfunctions.net',
  'googleapis.com',
];

function isBypassedHost(hostname) {
  const host = (hostname || '').toLowerCase();
  if (host.startsWith('ais-dev-')) return true;
  return BYPASSED_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith('.' + suffix)
  );
}

function isDevModuleRequest(url) {
  const path = url.pathname || '';
  if (
    path.startsWith('/node_modules/') ||
    path.startsWith('/@') ||
    path.startsWith('/src/') ||
    path.endsWith('.tsx') ||
    path.endsWith('.ts') ||
    path.endsWith('.jsx') ||
    path.endsWith('.mjs')
  ) {
    return true;
  }
  return (
    url.searchParams.has('v') ||
    url.searchParams.has('t') ||
    url.searchParams.has('import')
  );
}

function isStaticAssetRequest(url) {
  const path = url.pathname || '';
  return (
    path.startsWith('/assets/') ||
    /\.(js|css|png|jpg|jpeg|webp|svg|ico|woff|woff2|webmanifest)$/i.test(path)
  );
}

function isSafeToCache(request, response) {
  if (!response || response.status !== 200 || response.type !== 'basic') {
    return false;
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const path = new URL(request.url).pathname || '';
  // Guard against SPA fallback index.html poisoning JS/CSS/icon cache slots
  if (
    /\.(js|css|png|svg|ico|woff|woff2|webmanifest)$/i.test(path) &&
    contentType.includes('text/html')
  ) {
    return false;
  }
  return true;
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  if (!self.caches) return;
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        APP_SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (self.caches) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        );
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !self.caches) return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Always bypass Firebase, Auth, Firestore, Realtime DB, Functions, and dev hosts
  if (isBypassedHost(url.hostname)) return;

  // Bypass all cross-origin requests (APIs, fonts, payment gateways, maps, etc.)
  if (url.origin !== self.location.origin) return;

  // Always bypass backend API routes, Firebase reserved paths, and Vite dev modules
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/__/') ||
    url.pathname === '/sw.js' ||
    isDevModuleRequest(url)
  ) {
    return;
  }

  // Navigation / HTML: Network-first so deploys take effect immediately
  const acceptHeader = request.headers.get('accept') || '';
  const isNavigation =
    request.mode === 'navigate' ||
    acceptHeader.includes('text/html') ||
    url.pathname === '/' ||
    url.pathname === '/index.html';

  if (isNavigation) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isSafeToCache(request, response)) {
            const copy = response.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => {
                cache.put('/index.html', copy.clone());
                cache.put(request, copy);
              })
              .catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) ||
            (await caches.match('/index.html')) ||
            (await caches.match('/'));
          return cached || Response.error();
        })
    );
    return;
  }

  // Static app-shell assets: Stale-while-revalidate
  if (isStaticAssetRequest(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (isSafeToCache(request, response)) {
              cache.put(request, response.clone()).catch(() => undefined);
            }
            return response;
          })
          .catch(() => undefined);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const networkResponse = await networkPromise;
        return networkResponse || Response.error();
      })
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
