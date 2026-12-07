/**
 * What this device can do about push notifications, decided from facts the
 * browser gives us. Pure, so each case is tested without a real phone.
 */

export type PushFacts = {
  userAgent: string;
  /** More than one touch point: tells an iPad from a Mac (both say "Macintosh"). */
  maxTouchPoints: number;
  /** Opened from the Home Screen icon rather than in a browser tab. */
  standalone: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  /** `Notification.permission`, or null when the API does not exist. */
  permission: "default" | "granted" | "denied" | null;
};

export type PushSupport =
  /** iPhone or iPad in a browser tab: must be added to the Home Screen first. */
  | "iosNeedsInstall"
  | "unsupported"
  | "denied"
  /** Can ask for permission, on a tap. */
  | "canAsk"
  | "granted";

export function isIos(facts: Pick<PushFacts, "userAgent" | "maxTouchPoints">): boolean {
  return (
    /iPad|iPhone|iPod/.test(facts.userAgent) ||
    (/Macintosh/.test(facts.userAgent) && facts.maxTouchPoints > 1)
  );
}

export function pushSupport(facts: PushFacts): PushSupport {
  // On iOS the push API only exists inside the installed app, so check this first.
  if (isIos(facts) && !facts.standalone) return "iosNeedsInstall";
  if (!facts.hasServiceWorker || !facts.hasPushManager || facts.permission === null) return "unsupported";
  if (facts.permission === "denied") return "denied";
  return facts.permission === "granted" ? "granted" : "canAsk";
}

/** The VAPID public key as the bytes `pushManager.subscribe` expects. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
