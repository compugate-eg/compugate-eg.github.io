/* Compugate price list - service worker
   ---------------------------------------------------------------------------
   This worker is registered at "/", so its scope is the whole origin. Four
   other apps live on the same origin (/khatma/, /lebs-el-yom/,
   /khetet-el-wagabat/, /prayer-times-qibla/) and keep their own workers and
   their own caches. So this worker handles ONLY the catalog's own URLs: its
   HTML, the manifest, the icons and photos.js. Every other request on the
   origin is left alone - no respondWith, no cache read, no cache write - and
   goes straight to the network. It also deletes only its own old caches.

   HTML (the prices): network first, so prices stay current when online; the
   last saved copy opens with no network and is labelled on screen as a saved
   copy that may be out of date.
   Icons and the manifest: cache first (they never change in place).
   photos.js (product pictures): from cache at once, refreshed in the
   background so a new picture shows up on the next open.
*/

const VERSION = 'v2';
const CACHE_PREFIX = 'compugate-';
const CACHE = CACHE_PREFIX + VERSION;

/* The catalog's own URLs. Nothing outside this list belongs to the catalog. */
const HTML_PATHS = ['/', '/index.html'];
const ASSET_PATHS = [
  '/manifest.json',
  '/photos.js',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png'
];
const CORE = HTML_PATHS.concat(ASSET_PATHS);

const NOTICE_STYLE = 'margin:0;padding:12px 14px;background:#fff3d6;border-bottom:1px solid #e6d6a8;' +
  'color:#5a4a13;font:600 15px/1.7 system-ui,"Segoe UI",Tahoma,sans-serif;text-align:center';
const SAVED_NOTICE = '<div id="saved-copy-notice" role="status" data-saved-copy="1" style="' + NOTICE_STYLE + '">' +
  'دي آخر نسخة محفوظة من الصفحة، والنت مش شغال دلوقتي. الأسعار اللي فيها ممكن تكون قديمة، ' +
  'افتح الصفحة والنت شغال عشان تشوف آخر الأسعار.</div>';

const OFFLINE_HTML = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>قائمة أسعار Compugate</title></head><body style="margin:0">' +
  '<div id="offline-notice" role="status" style="' + NOTICE_STYLE + '">' +
  'مفيش نت، والصفحة لسه مش محفوظة على الجهاز. افتحها والنت شغال مرة واحدة وهتفتح بعد كده من غير نت.</div>' +
  '<main style="max-width:720px;margin:0 auto;padding:24px 16px;font:16px/1.8 system-ui,\'Segoe UI\',Tahoma,sans-serif">' +
  '<h1 style="font-size:24px;margin:8px 0">قائمة أسعار Compugate</h1>' +
  '<p>الصفحة محتاجة نت أول مرة. جرّب تفتحها تاني والنت شغال.</p>' +
  '<p>لو محتاج تسأل عن الأسعار: <a href="https://wa.me/201283893627">واتساب المحل</a></p>' +
  '</main></body></html>';

/* Own-URL cache key: a navigation is never stored under a shared key. */
function keyFor(pathname) {
  return new Request(self.location.origin + pathname);
}

function isCatalogHtml(url) {
  return HTML_PATHS.indexOf(url.pathname) !== -1;
}

function isCatalogAsset(url) {
  return ASSET_PATHS.indexOf(url.pathname) !== -1;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map(async path => {
      try {
        const response = await fetch(path, { cache: 'reload' });
        if (response && response.ok) {
          await cache.put(keyFor(path), response);
        }
      } catch (error) {
        /* One missing file must not block the install. */
      }
    }));
    /* The catalog is already saved above, so taking over straight away keeps
       the offline page working while letting an existing install pick the
       fix up on the next visit. */
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        /* Only this app's own older caches. Other apps' caches stay. */
        .filter(name => name !== CACHE && name.indexOf(CACHE_PREFIX) === 0)
        .map(name => caches.delete(name))
    );
    await self.clients.claim();
  })());
});

/* Copy the saved page, label it on screen, and hand it back. The labelled
   copy is never written to the cache; the cache keeps the clean page. */
async function asSavedCopy(response) {
  let html = await response.text();
  const notice = SAVED_NOTICE;
  if (/<body[^>]*>/i.test(html)) {
    html = html.replace(/<body[^>]*>/i, tag => tag + notice);
  } else {
    html = notice + html;
  }
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('x-compugate-saved-copy', '1');
  return new Response(html, {
    status: response.status === 0 ? 200 : response.status,
    statusText: response.statusText,
    headers: headers
  });
}

async function savedHtml(cache, url) {
  const own = await cache.match(keyFor(url.pathname));
  if (own) return asSavedCopy(own);
  /* A navigation to "/" may only have "/index.html" saved, and the other way
     round. Both are the catalog's own URLs, each kept under its own key. */
  for (const path of HTML_PATHS) {
    if (path === url.pathname) continue;
    const other = await cache.match(keyFor(path));
    if (other) return asSavedCopy(other);
  }
  return null;
}

async function networkFirstHtml(request, url) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      await cache.put(keyFor(url.pathname), response.clone());
      return response;
    }
    const saved = await savedHtml(cache, url);
    if (saved) return saved;
    return response;
  } catch (error) {
    const saved = await savedHtml(cache, url);
    if (saved) return saved;
    return new Response(OFFLINE_HTML, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    await cache.put(keyFor(new URL(request.url).pathname), response.clone());
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const key = keyFor(new URL(request.url).pathname);
  const cached = await cache.match(key);
  const network = fetch(request).then(response => {
    if (response && response.ok && response.type === 'basic') {
      cache.put(key, response.clone());
    }
    return response;
  }).catch(() => null);
  if (cached) return cached;
  const response = await network;
  if (response) return response;
  return new Response('', { status: 504, statusText: 'Offline' });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && isCatalogHtml(url)) {
    event.respondWith(networkFirstHtml(request, url));
    return;
  }
  if (isCatalogAsset(url)) {
    event.respondWith(url.pathname === '/photos.js'
      ? staleWhileRevalidate(request)
      : cacheFirst(request));
    return;
  }

  /* Anything else - the other apps on this origin, any other path - is not
     the catalog's. No respondWith, so it goes straight to the network and
     keeps its own worker and its own cache. */
});
