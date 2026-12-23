/* SGA Cidadão — service worker: casca offline; API sempre pela rede */
const CACHE = 'sga-cidadao-v10'; /* v10: conta do cidadão, perfil e mapa com as camadas do município (22/12/2026) */
const SHELL = ['/app/', '/app/servicos.js', '/app/servidor.js', '/app/conta.js', '/app/manifest.webmanifest', '/app/icon-192.png', '/app/icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks =>
    Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.pathname.startsWith('/api/')) return;               // dados: sempre rede
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});

/* ── Avisos oficiais (Web Push): o servidor envia { titulo, corpo, nivel, tag, url } ── */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { corpo: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Aviso oficial — SGA', {
    body: d.corpo || '', icon: '/app/icon-192.png', badge: '/app/icon-192.png',
    tag: d.tag || 'sga-aviso', renotify: true, requireInteraction: d.nivel === 'vermelho',
    data: { url: d.url || '/app/' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/app/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(lista => {
    // aba do aplicativo já aberta: vai para o endereço do aviso (o pedido) e traz para a frente
    for (const c of lista) if (c.url.indexOf('/app') !== -1 && 'focus' in c) return (c.navigate ? c.navigate(url).catch(() => c) : Promise.resolve(c)).then(x => (x || c).focus());
    return self.clients.openWindow(url);
  }));
});
