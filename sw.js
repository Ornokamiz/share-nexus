/* Share Nexus · service worker do PWA.
   Só arquivos estáticos do próprio site. Nada de download de .exe, nada de
   sinalização PeerJS e nada de rede de terceiros passa por aqui. */
(() => {
  'use strict';

  const VERSAO = 'share-nexus-v1.1.2';
  const RAIZ = self.registration.scope;
  const INDICE = new URL('./index.html', RAIZ).href;
  const ARQUIVOS = [
    './',
    './index.html',
    './transmitir.html',
    './404.html',
    './styles.css',
    './transmitir.css',
    './efeitos.css',
    './app.js',
    './config.js',
    './efeitos.js',
    './transmitir.js',
    './favicon.svg',
    './manifest.webmanifest',
    './icones/tela.png',
    './icones/camera.png',
    './icones/microfone.png',
    './icones/som.png',
    './icones/sair.png',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png',
    './icons/apple-touch-icon.png',
    './vendor/peerjs.min.js'
  ].map((caminho) => new URL(caminho, RAIZ).href);

  function chaveDe(url) {
    try {
      const alvo = new URL(url, self.location.href);
      if (alvo.origin !== self.location.origin) return '';
      if (alvo.pathname.endsWith('/sw.js')) return '';
      if (alvo.pathname.includes('/downloads/') || alvo.pathname.endsWith('/SHA256SUMS.txt')) return '';
      alvo.search = '';
      return alvo.href;
    } catch {
      return '';
    }
  }

  self.addEventListener('install', (evento) => {
    evento.waitUntil(
      caches.open(VERSAO)
        .then((cache) => cache.addAll(ARQUIVOS))
        .then(() => self.skipWaiting())
        .catch(() => self.skipWaiting())
    );
  });

  self.addEventListener('activate', (evento) => {
    evento.waitUntil(
      caches.keys()
        .then((nomes) => Promise.all(
          nomes
            .filter((nome) => nome.startsWith('share-nexus-') && nome !== VERSAO)
            .map((nome) => caches.delete(nome))
        ))
        .then(() => self.clients.claim())
    );
  });

  self.addEventListener('fetch', (evento) => {
    const req = evento.request;
    if (req.method !== 'GET') return;
    const chave = chaveDe(req.url);
    if (!chave) return;

    if (req.mode === 'navigate') {
      evento.respondWith((async () => {
        try {
          const resposta = await fetch(req);
          if (resposta && resposta.ok) {
            const cache = await caches.open(VERSAO);
            cache.put(chave, resposta.clone());
          }
          return resposta;
        } catch {
          const cache = await caches.open(VERSAO);
          return (await cache.match(chave)) || (await cache.match(INDICE)) ||
            new Response('Share Nexus indisponível sem conexão.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
        }
      })());
      return;
    }

    evento.respondWith((async () => {
      const cache = await caches.open(VERSAO);
      const salvo = await cache.match(chave);
      const atual = fetch(req)
        .then((resposta) => {
          if (resposta && resposta.ok) cache.put(chave, resposta.clone());
          return resposta;
        })
        .catch(() => salvo);
      return salvo || await atual;
    })());
  });
})();
