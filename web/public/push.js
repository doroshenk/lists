/* global self, URL */
// Part of the service worker (vite.config.ts): shows push notifications, and opens the list that
// one is about when it is tapped. web/src/push/service-worker.test.ts tests it.

self.addEventListener('push', (event) => {
  let push;
  try {
    push = event.data.json();
  } catch {
    // A phone that is sent one and shows nothing may stop the app getting any more.
    push = { title: 'Something changed on your lists', path: '/', tag: 'lists' };
  }
  const text = (value) => typeof value === 'string' && value !== '';
  const title = text(push?.title) ? push.title : 'Something changed on your lists';
  const path = text(push?.path) ? push.path : '/';
  const tag = text(push?.tag) ? push.tag : 'lists';
  event.waitUntil(
    self.registration.showNotification(title, {
      icon: '/icons/icon-192.png',
      tag,
      renotify: true,
      data: { path },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(open(event.notification.data.path));
});

async function open(path) {
  const home = self.location.origin;
  let url = new URL(path, home);
  if (url.origin !== home) url = new URL('/', home);

  const [app] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!app) return self.clients.openWindow(url.href);
  try {
    await app.focus();
    if (app.url !== url.href) await app.navigate(url.href);
  } catch {
    await self.clients.openWindow(url.href);
  }
}
