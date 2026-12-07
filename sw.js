'use strict';

const cacheName = 'adivinalo-v2';
const files = [
  './', './index.html', './style.css', './app.js', './palabras.json',
  './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable.png',
  './dm-sans.woff2', './space-grotesk.woff2'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('adivinalo-') && key !== cacheName).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.open(cacheName)).match('./index.html')));
    return;
  }
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(request)) ?? fetch(request)));
});
