const CACHE = 'leadstand-v13';

// Se a rede demorar mais que isso, abre pelo cache (Wi-Fi ruim em evento)
const REDE_TIMEOUT = 4000;

function fetchComTimeout(request, ms, opts) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(request, opts).then(
      r => { clearTimeout(t); resolve(r); },
      e => { clearTimeout(t); reject(e); }
    );
  });
}

const LOCAL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

const CDN_CORS = [
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js'
];

const CDN_OPAQUE = [
  'https://cdn.tailwindcss.com/3.4.17'
];

// Instala a nova versão: falha se os arquivos locais essenciais não baixarem
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(async cache => {
      await Promise.all(
        LOCAL.map(async url => {
          const response = await fetch(url, { cache: 'reload' });
          if (!response || !response.ok) {
            throw new Error('Falha ao baixar arquivo essencial: ' + url);
          }
          await cache.put(url, response);
        })
      );

      // Bibliotecas do cdnjs: só guarda se a resposta vier válida (response.ok)
      await Promise.all(
        CDN_CORS.map(async url => {
          try {
            const response = await fetch(url, { mode: 'cors' });
            if (response && response.ok) {
              await cache.put(url, response);
            }
          } catch (error) {
            console.warn('Não foi possível pré-carregar CDN:', url);
          }
        })
      );

      // Tailwind CDN (sem CORS garantido)
      await Promise.all(
        CDN_OPAQUE.map(async url => {
          try {
            const response = await fetch(url, { mode: 'no-cors' });
            if (response && (response.ok || response.type === 'opaque')) {
              await cache.put(url, response);
            }
          } catch (error) {}
        })
      );
    })
  );
});

// Ativa a versão nova e limpa somente caches antigos
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key.startsWith('leadstand-') && key !== CACHE)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Recebe autorização do usuário para ativar a atualização
self.addEventListener('message', event => {
  if (event.data === 'ATIVAR_ATUALIZACAO') {
    self.skipWaiting();
  }
});

// Atualiza páginas sempre pela rede, usando cache como alternativa offline
self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.hostname === 'wa.me') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetchComTimeout(request, REDE_TIMEOUT, { cache: 'no-store' })
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE).then(cache => cache.put('./index.html', copy))
            );
          }
          return response;
        })
        .catch(async () => {
          return (
            await caches.match(request, { ignoreSearch: true }) ||
            await caches.match('./index.html') ||
            fetch(request)
          );
        })
    );
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      fetchComTimeout(request, REDE_TIMEOUT)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE).then(cache => cache.put(request, copy))
            );
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || fetch(request))
    );
    return;
  }

  // Recursos externos (CDNs): guarda apenas respostas válidas (ok) ou opacas do Tailwind
  event.respondWith(
    caches.match(request).then(hit => {
      if (hit) return hit;
      return fetch(request).then(response => {
        const isCdnjs = url.hostname === 'cdnjs.cloudflare.com';
        const podeGuardar = isCdnjs
          ? (response && response.ok)
          : (response && (response.ok || response.type === 'opaque'));
        if (podeGuardar) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE).then(cache => cache.put(request, copy))
          );
        }
        return response;
      });
    })
  );
});
