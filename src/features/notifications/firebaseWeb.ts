import { getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage, deleteToken, type Messaging } from 'firebase/messaging';

const firebaseOptions: FirebaseOptions = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;

export function isFirebaseWebConfigured(): boolean {
  return Boolean(firebaseOptions.apiKey && firebaseOptions.authDomain && firebaseOptions.projectId
    && firebaseOptions.messagingSenderId && firebaseOptions.appId && vapidKey);
}

function firebaseApp() {
  const existing = getApps().find((app) => app.name === 'pgbuddy-web');
  return existing || initializeApp(firebaseOptions, 'pgbuddy-web');
}

async function messagingServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) throw new Error('This browser does not support background notifications.');
  const existing = await navigator.serviceWorker.getRegistration('/');
  const scriptUrl = new URL('/firebase-messaging-sw.js', window.location.origin);
  scriptUrl.searchParams.set('config', JSON.stringify(firebaseOptions));
  if (existing) {
    const activeScript = existing.active?.scriptURL
      || existing.installing?.scriptURL
      || existing.waiting?.scriptURL
      || '';
    if (!activeScript) throw new Error('The existing application service worker is not ready.');
    if (new URL(activeScript).pathname !== scriptUrl.pathname) {
      throw new Error('Another application service worker already owns the site scope.');
    }
    if (activeScript !== scriptUrl.href) {
      const registration = await navigator.serviceWorker.register(scriptUrl, { scope: '/', updateViaCache: 'none' });
      await navigator.serviceWorker.ready;
      return registration;
    }
    return existing;
  }
  const registration = await navigator.serviceWorker.register(scriptUrl, { scope: '/', updateViaCache: 'none' });
  await navigator.serviceWorker.ready;
  return registration;
}

export async function getWebMessagingToken(): Promise<{ messaging: Messaging; token: string }> {
  if (!isFirebaseWebConfigured()) throw new Error('Firebase web messaging is not configured for this deployment.');
  if (!await isSupported()) throw new Error('This browser does not support Firebase web push notifications.');
  const messaging = getMessaging(firebaseApp());
  const registration = await messagingServiceWorker();
  const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new Error('Firebase did not return a web push token.');
  return { messaging, token };
}

export async function getWebMessaging(): Promise<Messaging> {
  if (!isFirebaseWebConfigured() || !await isSupported()) {
    throw new Error('Firebase web messaging is not configured or supported in this browser.');
  }
  return getMessaging(firebaseApp());
}

export { deleteToken, onMessage, isSupported };
