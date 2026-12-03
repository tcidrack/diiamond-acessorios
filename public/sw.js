/* Service worker do painel: recebe a notificação de pedido novo mesmo com o site fechado. */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { corpo: e.data?.text() } }
  e.waitUntil(
    self.registration.showNotification(d.titulo || 'Diiamond', {
      body: d.corpo || '',
      icon: '/logo-192.png',
      badge: '/logo-192.png',
      tag: d.url || 'diiamond',
      renotify: true,
      data: { url: d.url || '/admin/pedidos' },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || '/admin/pedidos', self.location.origin).href
  e.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of abertas) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus()
        if ('navigate' in c) return c.navigate(url)
        return
      }
    }
    return self.clients.openWindow(url)
  })())
})
