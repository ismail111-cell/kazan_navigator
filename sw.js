const CACHE_NAME = 'kazan-navigator-v4.0';
const CORE_ASSETS = [
    './',
    './index.html',
    './style.css',
    './manifest.json',
    './icon.svg',
    './icons.js',
    './i18n.js',
    './storage_audio.js',
    './data_layers.js',
    './weather_elevation.js',
    './routing_nav.js',
    './mosques_qibla.js',
    './app_main.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(CORE_ASSETS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    // Внешние картографические, погодные и OSM API всегда идут напрямую в сеть
    if (url.origin !== self.location.origin) return;

    // Network-first для своих файлов: обновления с Vercel видны сразу, но работает и офлайн
    event.respondWith(
        fetch(req)
            .then((res) => {
                if (res && res.status === 200) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                }
                return res;
            })
            .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
    );
});
