/* Compugate price list - service worker
   HTML (the prices): network first, so prices stay current when online, and the
   last cached copy opens with no network.
   Icons and the manifest: cache first (they never change in place).
   photos.js (product pictures): served from cache at once, refreshed in the
   background so a new picture shows up on the next open. */
const VERSION = 'v1';
const CACHE = 'compugate-' + VERSION;
const HTML_KEY = './index.html';
const CORE = [
  './',
  './index.html',
  './photos.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function networkFirstHtml(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(HTML_KEY, response.clone());
    } else {
      const cached = await cache.match(HTML_KEY);
      if (cached) return cached;
    }
    return response;
  } catch (error) {
    const cached = await cache.match(HTML_KEY);
    if (cached) return cached;
    return new Response(
      '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>مفيش نت</title><p style="font:16px system-ui;padding:24px">' +
      'الصفحة مش محفوظة على الجهاز ولسه محتاجة نت عشان تفتح أول مرة.</p></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    await cache.put(request, response.clone());
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const network = fetch(request).then(response => {
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone());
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
  if (url.pathname.endsWith('/sw.js')) return;

  const accept = request.headers.get('accept') || '';
  const isHtml = request.mode === 'navigate' || accept.includes('text/html');

  if (isHtml) {
    event.respondWith(networkFirstHtml(request));
    return;
  }
  if (url.pathname.endsWith('/photos.js')) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }
  event.respondWith(cacheFirst(request));
});
