importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js');

const configParam = new URL(self.location.href).searchParams.get('config');
if (!configParam) throw new Error('Firebase messaging service worker is missing its public configuration.');

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

firebase.initializeApp(JSON.parse(configParam));

self.addEventListener('message', (event) => {
  if (event.data?.type === 'PG_BUDDY_CLEAR_NOTIFICATIONS') {
    event.waitUntil(self.registration.getNotifications().then((notifications) => {
      notifications.forEach((notification) => notification.close());
    }));
  }
});

self.addEventListener('notificationclick', (event) => {
  const notificationId = event.notification?.data?.appNotificationId;
  if (typeof notificationId !== 'string') return;
  event.notification.close();
  event.stopImmediatePropagation();
  event.waitUntil((async () => {
    const target = new URL('/', self.location.origin);
    target.searchParams.set('notificationId', notificationId);
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client && 'navigate' in client) {
        await client.navigate(target.href);
        await client.focus();
        return;
      }
    }
    await self.clients.openWindow(target.href);
  })());
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const notification = payload.notification || {};
  const title = notification.title || 'PG Buddy';
  const options = {
    body: notification.body || 'A new update is available.',
    icon: '/favicon.ico',
    tag: data.appNotificationId || undefined,
    renotify: false,
    data: { appNotificationId: data.appNotificationId || '' },
  };
  return self.registration.showNotification(title, options);
});
