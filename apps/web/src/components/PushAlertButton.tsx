import { useEffect, useState } from 'react';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

/** Subscribes with the server's current key, replacing an outdated subscription. */
async function syncSubscription(reg: ServiceWorkerRegistration): Promise<boolean> {
  const keyRes = await fetch('/api/push/vapid-public-key');
  if (!keyRes.ok) return false;
  const { publicKey } = (await keyRes.json()) as { publicKey: string };
  const key = urlBase64ToUint8Array(publicKey);

  let sub = await reg.pushManager.getSubscription();
  const current = sub?.options.applicationServerKey;
  if (sub && current && new Uint8Array(current).join() !== key.join()) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key as unknown as BufferSource,
  });

  const saved = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sub.toJSON()),
  });
  return saved.ok;
}

export function PushAlertButton() {
  const [supported, setSupported] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ok =
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window;
    setSupported(ok);
    if (!ok) return;

    navigator.serviceWorker.ready
      .then(async (reg) => {
        // "On" only once the server has confirmed it holds a current subscription.
        if (await reg.pushManager.getSubscription()) {
          setSubscribed(await syncSubscription(reg));
        }
      })
      .catch(() => {});
  }, []);

  if (!supported) return null;

  async function togglePush() {
    if (busy) return;
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: existing.endpoint }),
        });
        await existing.unsubscribe();
        setSubscribed(false);
        return;
      }

      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;

      setSubscribed(await syncSubscription(reg));
    } catch {
      // Ignore unsupported/blocked push environments
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void togglePush()}
      aria-pressed={subscribed}
      title="Opt in to wicket push alerts"
      className={`inline-flex items-center min-h-[44px] px-3 rounded-lg border text-xs font-medium cursor-pointer ${
        subscribed
          ? 'border-[var(--wicket)] bg-[var(--wicket)]/15 text-[var(--wicket)]'
          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text)]'
      }`}
    >
      {subscribed ? 'Wicket Alerts On' : 'Wicket Alerts'}
    </button>
  );
}
