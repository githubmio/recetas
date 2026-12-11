/* Service worker de Mi Recetario.
   - App (html, js, css, datos): primero la red, si no hay conexión usa la copia guardada.
     Así, cuando subes una versión nueva a GitHub, el móvil la coge sola al abrir la app.
   - Imágenes: se guardan la primera vez y luego se usan sin conexión. */
const SHELL = 'recetario-app';
const IMAGES = 'recetario-img';
const SHELL_FILES = ['./', 'index.html', 'styles.css', 'config.js', 'app.js', 'manifest.webmanifest', 'version.json',
  'data/recetas.json', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'fonts/bricolage.woff2', 'fonts/figtree.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await Promise.all(SHELL_FILES.map((u) => fetch(u, { cache: 'no-cache' }).then((r) => r.ok && shell.put(u, r)).catch(() => {})));
    // Precarga de las fotos para usarlas sin conexión.
    try {
      const data = await (await caches.match('data/recetas.json')).json();
      const imgs = await caches.open(IMAGES);
      const urls = data.recipes.flatMap((r) => [r.photo, ...(r.pages || [])]).filter(Boolean);
      for (const u of urls) { if (!(await imgs.match(u))) await imgs.add(u).catch(() => {}); }
    } catch (_) { /* sin conexión: se guardarán al verlas */ }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![SHELL, IMAGES].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }

async function networkFirst(req, key) {
  const cache = await caches.open(SHELL);
  const net = fetch(req.url, { cache: 'no-cache' }).then((r) => {
    if (r.ok) cache.put(key, r.clone());
    return r;
  });
  const cached = await cache.match(key, { ignoreSearch: true });
  if (!cached) return net;
  // Si la red tarda mucho, abre con la copia guardada (la nueva quedará lista para la próxima vez).
  return Promise.race([net, timeout(3500)]).catch(() => cached);
}

async function cacheFirst(req) {
  const cache = await caches.open(IMAGES);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') cache.put(req, r.clone());
  return r;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.endsWith('version.json') && url.search) return; // comprobación de versión: siempre red
    if (/\.(jpe?g|png|webp|gif|svg|woff2)$/i.test(url.pathname) || url.pathname.includes('/vendor/')) { e.respondWith(cacheFirst(req)); return; }
    const scope = new URL(self.registration.scope);
    let key = url.pathname.slice(scope.pathname.length) || 'index.html';
    if (req.mode === 'navigate') key = 'index.html';
    e.respondWith(networkFirst(req.mode === 'navigate' ? new Request(new URL('index.html', scope)) : req, key));
  } else if (url.hostname === 'i.ytimg.com') {
    e.respondWith(cacheFirst(req));
  }
});
