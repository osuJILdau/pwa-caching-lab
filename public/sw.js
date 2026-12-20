const CACHE_VERSION = 'v2';
const STATIC_CACHE = 'static-' + CACHE_VERSION;
const RUNTIME_CACHE = 'runtime-' + CACHE_VERSION;
const APP_SHELL = [
  '/', '/index.html', '/offline.html', '/styles.css', '/app.js',
  '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await cache.addAll(APP_SHELL);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keys = await caches.keys();
    const old = keys.filter(key =>
      /^(static|runtime)-v\d+$/.test(key) &&
      key !== STATIC_CACHE && key !== RUNTIME_CACHE
    );
    await Promise.all(old.map(key => caches.delete(key)));

    // При изменении списка файлов в той же версии убираем старую статику.
    const cache = await caches.open(STATIC_CACHE);
    for (const request of await cache.keys()) {
      if (!APP_SHELL.includes(new URL(request.url).pathname)) {
        await cache.delete(request);
      }
    }
  })());
});

// Сбой записи в Cache Storage не должен прерывать успешный ответ сервера.
async function fetchAndSave(request, cacheName) {
  // Открываем кэш сразу. За время долгого запроса версия может смениться.
  const [response, cache] = await Promise.all([
    fetch(request),
    caches.open(cacheName).catch(() => null)
  ]);
  if (cache && response.ok && response.status !== 206) {
    try {
      await cache.put(request, response.clone());
    } catch (error) {
      console.warn('Не удалось сохранить ответ', error);
    }
  }
  return response;
}

async function navigate(request) {
  try {
    return await fetch(request);
  } catch {
    const saved = await caches.match(request, { cacheName: STATIC_CACHE });
    return saved || caches.match('/offline.html', { cacheName: STATIC_CACHE });
  }
}

async function cacheFirst(request) {
  const saved = await caches.match(request, { cacheName: STATIC_CACHE });
  return saved || fetchAndSave(request, STATIC_CACHE);
}

function offlineJson() {
  return new Response(JSON.stringify({ offline: true, items: [] }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' }
  });
}

// Метка нужна только странице. В самом кэше лежит исходный ответ.
function fromCache(response) {
  const headers = new Headers(response.headers);
  headers.set('X-Data-Source', 'cache');
  return new Response(response.body, { headers, status: response.status });
}

async function networkFirst(request) {
  try {
    return await fetchAndSave(request, RUNTIME_CACHE);
  } catch {
    const saved = await caches.match(request, { cacheName: RUNTIME_CACHE });
    return saved ? fromCache(saved) : offlineJson();
  }
}

function staleWhileRevalidate(event) {
  const request = event.request;
  const saved = caches.match(request, { cacheName: RUNTIME_CACHE });
  const fresh = fetchAndSave(request, RUNTIME_CACHE).catch(offlineJson);

  // Даже если уже отдали старый ответ, дождёмся окончания записи нового.
  event.waitUntil(fresh.then(() => undefined));
  return saved.then(response => response ? fromCache(response) : fresh);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      !['http:', 'https:'].includes(url.protocol)) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigate(request));
  } else if (url.pathname === '/api/news') {
    event.respondWith(networkFirst(request));
  } else if (url.pathname === '/api/tips') {
    event.respondWith(staleWhileRevalidate(event));
  } else if (!url.pathname.startsWith('/api/')) {
    event.respondWith(cacheFirst(request));
  }
});
