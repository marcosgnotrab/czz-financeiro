/* CZZ Financeiro — service worker conservador (PWA básico).
 *
 * Cache-first SOMENTE para GET same-origin dos arquivos do próprio app;
 * a rede é o fallback e atualiza o cache em segundo plano. Os DADOS do
 * app (lançamentos, senhas em hash) vivem no localStorage — o service
 * worker nunca os toca.
 *
 * Para forçar atualização geral, suba CACHE_VERSION.
 */
var CACHE_VERSION = 'czz-financeiro-v4-20261220';
var APP_FILES = [
  './',
  './index.html',
  './app.js',
  './supabase-client.js',
  './style.css',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './logo-concretizze.png'
];
/* config.js NÃO entra no cache: ele liga/desliga o backend e precisa
 * ser lido fresco da rede a cada ativação. */

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return cache.addAll(APP_FILES);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE_VERSION ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then(function (cached) {
      var rede = fetch(event.request).then(function (resp) {
        if (resp && resp.ok) {
          var copia = resp.clone();
          caches.open(CACHE_VERSION).then(function (cache) {
            cache.put(event.request, copia);
          });
        }
        return resp;
      }).catch(function () { return cached; });
      return cached || rede;
    })
  );
});
