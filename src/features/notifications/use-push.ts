"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { base64UrlToBytes, pushSupport, type PushSupport } from "./platform";

export type PushState =
  | { status: "checking" }
  | { status: "iosNeedsInstall" | "unsupported" | "denied" | "notConfigured" }
  /** Allowed to ask, or allowed but this device is not registered yet. */
  | { status: "off"; failed: boolean }
  | { status: "on" };

function currentSupport(): PushSupport {
  return pushSupport({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone:
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    permission: "Notification" in window ? Notification.permission : null,
  });
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

/**
 * Push notifications on this device: what is possible, turning them on (the
 * permission is only ever asked after a tap) and off.
 */
export function usePush(vapidPublicKey: string | null) {
  const [state, setState] = useState<PushState>({ status: "checking" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const support = currentSupport();
      if (support === "iosNeedsInstall" || support === "unsupported" || support === "denied") {
        return { status: support } as const;
      }
      if (!vapidPublicKey) return { status: "notConfigured" } as const;
      if (support === "canAsk") return { status: "off", failed: false } as const;
      const subscription = await (await registration()).pushManager.getSubscription();
      return subscription ? ({ status: "on" } as const) : ({ status: "off", failed: false } as const);
    })()
      .catch(() => ({ status: "off", failed: false }) as const)
      .then((next) => {
        if (!cancelled) setState(next);
      });
    return () => {
      cancelled = true;
    };
  }, [vapidPublicKey]);

  /** Call from a tap handler: browsers refuse a permission prompt otherwise. */
  const enable = useCallback(async () => {
    if (!vapidPublicKey) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission === "denied") return setState({ status: "denied" });
      if (permission !== "granted") return setState({ status: "off", failed: false });
      const worker = await registration();
      const subscription =
        (await worker.pushManager.getSubscription()) ??
        (await worker.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(vapidPublicKey),
        }));
      const saved = await api("POST", "/api/me/push-subscriptions", subscription.toJSON());
      setState(saved.ok ? { status: "on" } : { status: "off", failed: true });
    } catch {
      setState({ status: "off", failed: true });
    } finally {
      setBusy(false);
    }
  }, [vapidPublicKey]);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      const subscription = await (await registration()).pushManager.getSubscription();
      if (subscription) {
        await api("DELETE", "/api/me/push-subscriptions", { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setState({ status: "off", failed: false });
    } catch {
      // Still registered: leave the state as it is.
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, busy, enable, disable };
}
