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

export type PushState = 'subscribed' | 'browser-only' | 'denied' | 'unsupported';

export async function getPushStatus(): Promise<PushState> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'browser-only';
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'browser-only';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub ? 'subscribed' : 'browser-only';
  } catch {
    return 'browser-only';
  }
}

export async function subscribeToPush(matchId: string, kinds: string[]): Promise<PushState> {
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
    const existing = await reg.pushManager.getSubscription();
    const sub = existing ?? await reg.pushManager.subscribe({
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

export async function sendTestPush(matchId: string): Promise<'sent-push' | 'sent-local' | 'denied' | 'unsupported' | 'failed'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  try {
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api.pushTest(sub.endpoint, matchId);
        return 'sent-push';
      }
    }
    showLocalNotification('Krikbuzz Live alerts are on', 'You will get notified here when wickets fall.', `kb-test-${Date.now()}`, { matchId });
    return 'sent-local';
  } catch {
    return 'failed';
  }
}

export function showLocalNotification(title: string, body: string, tag = 'krikbuzz', data?: { matchId?: string; seq?: number }): void {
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
            data,
          })
        )
        .catch(() => new Notification(title, { body, icon: '/icons/icon-192.png' }));
    } else {
      new Notification(title, { body, icon: '/icons/icon-192.png' });
    }
  } catch {
    // ignore
  }
}
