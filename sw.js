const CACHE_NAME = 'stone-age-lyrics-cache-v13';

const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './words.js',
  './manifest.json',
  './bg-cave.png',
  './stone-panel.png',
  './stone-rules.png',
  './stone-btn.png',
  './stone-square.png',
  './stone-score.png',
  './avatar-blue.png',
  './avatar-red.png',
  './app-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

// Сначала запрашиваем свежую версию с сервера, а при отсутствии сети берём из кэша
self.addEventListener('fetch', (event) => {
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        const responseClone = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseClone);
        });
        return networkResponse;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
