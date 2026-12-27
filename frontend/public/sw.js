// Krikbuzz Live service worker: opens offline, and shows push alerts.
const VERSION = 'krikbuzz-v5';
const SHELL = ['/', '/manifest.json', '/icons/icon.svg', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const keep = (request, response) => {
  if (response.ok && response.type === 'basic') { const copy = response.clone(); void caches.open(VERSION).then((c) => c.put(request, copy)); }
  return response;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Scores are never served from this cache. The app keeps its own copy of the last match and says so when it shows it.
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;
  if (request.mode === 'navigate') {
    // Every page is the same document. Network first, so a new release is picked up at once.
    event.respondWith(fetch(request).then((r) => keep('/', r)).catch(() => caches.match('/')));
    return;
  }
  // Built files have their content in their name, so the saved copy is always the right one
  if (/^\/(assets|models|icons)\//.test(url.pathname)) event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((r) => keep(request, r))));
});

self.addEventListener('push', (event) => {
  let alert = {};
  try { alert = event.data.json(); } catch { alert = { body: event.data ? event.data.text() : '' }; }
  const data = alert.data || {};
  event.waitUntil(self.registration.showNotification(alert.title || 'Krikbuzz Live', {
    body: alert.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data,
    tag: data.matchId ? `kb-${data.matchId}-${data.seq}` : 'krikbuzz', // same tag as the page's own alert, so one ball never shows twice
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { matchId, seq } = event.notification.data || {};
  const target = matchId ? `/m/${encodeURIComponent(matchId)}${seq ? `?ball=${seq}` : ''}` : '/';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
    const tab = tabs.find((t) => 'focus' in t);
    if (tab) return tab.navigate(target).then((t) => (t || tab).focus()).catch(() => self.clients.openWindow(target));
    return self.clients.openWindow(target);
  }));
});
