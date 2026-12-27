/** Web Push alerts, with plain browser notifications as the fallback. */
import { api } from './api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeToPush(matchId: string, kinds: string[]): Promise<'subscribed' | 'browser-only' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return 'browser-only';
  }

  try {
    const keyResp = await api.pushPublicKey();
    if (!keyResp.enabled || !keyResp.public_key) return 'browser-only';

    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyResp.public_key) as BufferSource,
    });
    const json = sub.toJSON();
    if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
      await api.pushSubscribe(matchId, {
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      }, kinds);
      return 'subscribed';
    }
    return 'browser-only';
  } catch {
    return 'browser-only';
  }
}

export async function unsubscribePush(): Promise<void> {
  try {
    const sub = await (await navigator.serviceWorker?.ready)?.pushManager?.getSubscription();
    if (sub) { await api.pushUnsubscribe(sub.endpoint); await sub.unsubscribe(); }
  } catch { /* nothing to undo */ }
}

export function showLocalNotification(title: string, body: string, tag = 'krikbuzz'): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-192.png',
            tag,
          })
        )
        .catch(() => new Notification(title, { body, icon: '/icons/icon.svg' }));
    } else {
      new Notification(title, { body, icon: '/icons/icon.svg' });
    }
  } catch {
    // ignore
  }
}
