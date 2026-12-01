// service-worker.js
// Estratégia:
//  - Assets do app: cache-first (pré-cacheados no install).
//  - Tailwind CDN (cross-origin): pré-cacheado como resposta opaca + stale-while-revalidate,
//    para o app abrir estilizado mesmo offline.
//  - Atualização: ao mudar CACHE_VERSION (junto com APP_VERSION em settings.js), o novo SW
//    pré-cacheia tudo, assume o controle e apaga caches antigos.
const CACHE_VERSION = '1.9.4';
const CACHE = `treino-v${CACHE_VERSION}`;

const TAILWIND_CDN = 'https://cdn.tailwindcss.com';

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './db.js',
  './store.js',
  './ui.js',
  './toast.js',
  './router.js',
  './exercises.js',
  './exercise-picker.js',
  './workouts.js',
  './sessions.js',
  './history.js',
  './body.js',
  './photos.js',
  './settings.js',
  './seed.js',
  './program.js',
  './nivel.js',
  './rest-timer.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

async function precache() {
  const cache = await caches.open(CACHE);
  // Busca cada arquivo com "?v=<versão>" para furar caches intermediários (CDN/LiteSpeed da
  // hospedagem) e com cache: 'reload' para ignorar o cache HTTP do navegador.
  // A resposta é guardada sob a URL limpa, que é a que o app pede.
  await Promise.all(ASSETS.map(async (u) => {
    const url = new URL(u, self.location);
    const busted = new URL(url);
    busted.searchParams.set('v', CACHE_VERSION);
    const res = await fetch(busted, { cache: 'reload' });
    if (!res.ok) throw new Error(`[sw] falha ao baixar ${u}: ${res.status}`);
    await cache.put(url, res);
  }));
  // CDN: falha aqui não deve impedir a instalação
  try {
    const res = await fetch(new Request(TAILWIND_CDN, { mode: 'no-cors' }));
    await cache.put(TAILWIND_CDN, res);
  } catch (err) {
    console.warn('[sw] não foi possível pré-cachear o Tailwind', err);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isTailwind(url) {
  return url.hostname === 'cdn.tailwindcss.com';
}

async function staleWhileRevalidate(req, key) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key);
  const network = fetch(req).then(res => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(key, res.clone());
    return res;
  }).catch(() => null);
  return cached || (await network) || Response.error();
}

async function cacheFirst(req) {
  const cached = await caches.match(req, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res.ok) {
      const clone = res.clone();
      caches.open(CACHE).then(c => c.put(req, clone));
    }
    return res;
  } catch (err) {
    if (req.mode === 'navigate') {
      const shell = await caches.match('./index.html');
      if (shell) return shell;
    }
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  if (isTailwind(url)) {
    // A URL raiz do CDN é a chave estável no cache
    event.respondWith(staleWhileRevalidate(req, url.pathname === '/' ? TAILWIND_CDN : req));
    return;
  }
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    // Navegações sempre caem no shell (o app usa rotas por hash)
    event.respondWith(caches.match('./index.html').then(r => r || cacheFirst(req)));
    return;
  }
  event.respondWith(cacheFirst(req));
});
