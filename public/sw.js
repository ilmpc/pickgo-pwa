// Хранятся только статические файлы. Страницы с заказами в кэш не попадают.
const CACHE = 'pickgo-2', FILES = ['/app.css', '/app.js', '/htmx.js', '/icon.png', '/offline.html']
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))) })
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k)
  await self.clients.claim()
})()))
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (e.request.mode === 'navigate') return e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')))
  if (FILES.includes(url.pathname)) e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url.pathname, copy))) }
    return r
  }).catch(() => caches.match(url.pathname)))
})
const local = u => { try { const x = new URL(u, location.origin); return x.origin === location.origin ? x.pathname + x.search : '/tasks' } catch { return '/tasks' } }
self.addEventListener('push', e => {
  let n = {}
  try { n = e.data.json() } catch {}
  // Safari отзывает подписку, если push не показал уведомление, поэтому показываем всегда.
  e.waitUntil(Promise.all([
    self.registration.showNotification(n.title || 'Pick&Go', { body: n.body || 'Откройте список заказов', tag: n.tag, renotify: !!n.tag, icon: '/icon.png', data: local(n.url || '/tasks') }),
    self.clients.matchAll({ type: 'window' }).then(all => all.forEach(c => c.postMessage({ refresh: true }))),
  ]))
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const open = e.notification.data || '/tasks'
  e.waitUntil((async () => {
    const [c] = await self.clients.matchAll({ type: 'window' })
    if (!c) return self.clients.openWindow(open)
    await c.focus(); c.postMessage({ open })
  })())
})
