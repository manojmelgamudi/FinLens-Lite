/* FinLens Service Worker notification handlers (imported by Workbox SW) */

self.addEventListener('message', (event) => {
  const msg = event && event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'FINLENS_SHOW_NOTIFICATION') {
    const title = msg.title || 'FinLens';
    const options = {
      body: msg.body || '',
      icon: msg.icon || './pwa-192x192.png',
      badge: msg.badge || './pwa-192x192.png',
      tag: msg.tag || undefined,
      renotify: Boolean(msg.renotify),
      data: msg.data || {},
    };
    event.waitUntil(self.registration.showNotification(title, options));
  }
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const payload = (notification && notification.data) || {};
  if (notification) {
    notification.close();
  }

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of allClients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'FINLENS_NOTIFICATION_CLICK',
            payload,
          });
          return;
        }
      }

      if (self.clients.openWindow) {
        const opened = await self.clients.openWindow('./');
        if (opened && 'postMessage' in opened) {
          // Give the newly opened app shell a moment to mount listeners
          setTimeout(() => {
            try {
              opened.postMessage({
                type: 'FINLENS_NOTIFICATION_CLICK',
                payload,
              });
            } catch {
              // ignore if client closed
            }
          }, 800);
        }
      }
    })()
  );
});
