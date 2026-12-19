const MANIFEST = __MANIFEST__;
// Имя включает адрес: на одном домене может лежать несколько сайтов.
const CACHE = `cardholder:${self.registration.scope}`;
const abs = (f) => new URL(f, self.registration.scope).href;
const key = (f, rev) => `${abs(f)}?rev=${rev}`;
const byUrl = new Map(MANIFEST.map(([f, rev]) => [abs(f), key(f, rev)]));
byUrl.set(abs(''), byUrl.get(abs('index.html')));

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  for (const [f, rev] of MANIFEST) {
    const k = key(f, rev);
    if (await cache.match(k)) continue; // неизменённые файлы не качаем повторно
    const res = await fetch(abs(f), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${f}: ${res.status}`);
    // Хостинг может перенаправить index.html на «/»: сохраняем чистый ответ, иначе Safari его отвергнет.
    await cache.put(k, res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res);
  }
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  const keep = new Set(byUrl.values());
  for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
  await self.clients.claim();
})()));

self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  url.search = ''; url.hash = '';
  const k = byUrl.get(url.href);
  if (!k) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(k)).then((r) => r || fetch(e.request)));
});
