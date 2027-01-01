const CACHE_NAME = 'stone-age-lyrics-cache-v4';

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

// Сохраняем все файлы игры в память устройства при установке
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// Удаляем старый кэш при обновлении версии игры
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

// Отдаём файлы из кэша, если нет интернета (и обновляем в фоне, если сеть есть)
self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
      return cachedResponse || fetch(event.request);
    })
  );
});
