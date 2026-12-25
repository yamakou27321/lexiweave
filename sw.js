/* ============================================================
 * sw.js — アプリ本体だけをキャッシュ（API応答はキャッシュしない）
 * ============================================================ */
const CACHE = 'lexiweave-shell-v38';
const SHELL = [
  './',
  './index.html',
  './yt-player.html',
  './styles.css',
  './js/core.js',
  './js/preset.js',
  './js/store.js',
  './js/api.js',
  './js/dopa.js',
  './js/app.js',
  './js/config.js',
  './js/sync-core.js',
  './js/persist.js',
  './js/tutorial.js',
  './js/ai-client.js',
  './js/ui.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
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
  if (url.origin !== self.location.origin) return; // 外部APIはそのまま
  if (url.pathname.startsWith('/api/')) return; // ローカルプロキシ・TTSはキャッシュしない

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // ネット優先（更新が確実に反映される）。オフライン時のみキャッシュを使う
  event.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || Response.error()))
  );
});
