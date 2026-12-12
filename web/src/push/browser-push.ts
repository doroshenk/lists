import { isInstalled, isIphone } from '../first-run/phone';
import { amplifyPushApi, type PushAddress, type PushApi } from './amplify-push-api';
import type { PushClient, PushStatus } from './push';

const WORKER_PATIENCE_MS = 10_000;
/** Signing out waits for this, so it should not wait long. */
const FORGET_PATIENCE_MS = 5_000;

/** Push notifications, as browsers do them. */
export const browserPush = (api: PushApi): PushClient => ({
  async status() {
    const obstacle = obstacleNow();
    if (obstacle) return obstacle;
    const subscription = await currentSubscription();
    if (!subscription || Notification.permission !== 'granted') return 'off';
    // Someone else may have been signed in here when it was last saved.
    api.save(addressOf(subscription)).catch(() => undefined);
    return 'on';
  },

  async turnOn() {
    const obstacle = obstacleNow();
    if (obstacle) return obstacle;
    // First, because an iPhone asks only while a tap is being handled.
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';

    const { pushManager } = await readyWorker();
    const subscription = await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytesOf(await api.key()),
    });
    try {
      await api.save(addressOf(subscription));
    } catch (error) {
      await subscription.unsubscribe();
      throw error;
    }
    return 'on';
  },

  async turnOff() {
    const subscription = await currentSubscription();
    if (!subscription) return;
    // This alone stops them. The API finds out when it next tries to send one.
    await subscription.unsubscribe();
    await api.remove(subscription.endpoint).catch(() => undefined);
  },

  async forget() {
    const subscription = await currentSubscription();
    if (subscription) await soon(api.remove(subscription.endpoint), FORGET_PATIENCE_MS);
  },
});

export const amplifyPush = browserPush(amplifyPushApi);

/** Why push notifications cannot be turned on, if they cannot. */
function obstacleNow(): PushStatus | undefined {
  if (isIphone() && !isInstalled()) return 'not-installed';
  const { Notification: notification, PushManager: manager } = globalThis as Partial<
    typeof globalThis
  >;
  if (!workers() || !notification || !manager) return 'unavailable';
  return notification.permission === 'denied' ? 'blocked' : undefined;
}

/** What looks after service workers, where there is such a thing. */
const workers = () => (navigator as Partial<Navigator>).serviceWorker;

const currentSubscription = async (): Promise<PushSubscription | null | undefined> =>
  (await workers()?.getRegistration())?.pushManager.getSubscription();

/** What the promise gives, unless it takes longer than that. */
function soon<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('No answer'));
    }, ms);
  });
  return Promise.race([promise, late]).finally(() => {
    clearTimeout(timer);
  });
}

/** The service worker, which the first visit may still be loading. */
function readyWorker(): Promise<ServiceWorkerRegistration> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('No service worker'));
    }, WORKER_PATIENCE_MS);
    void navigator.serviceWorker.ready.then((registration) => {
      clearTimeout(timer);
      resolve(registration);
    });
  });
}

function addressOf(subscription: PushSubscription): PushAddress {
  const { p256dh = '', auth = '' } = subscription.toJSON().keys ?? {};
  return { endpoint: subscription.endpoint, p256dh, auth };
}

function bytesOf(base64url: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64url.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}
