import "server-only";
import * as webpush from "web-push";
import { isHosted, vapidKeys } from "./env";
import type { PushTransport } from "./services/push";

/**
 * Web Push with our own VAPID keys: no paid third party (PROMPT_MVP §5).
 * `null` when the keys are not configured; the app then works without push.
 */
export function getPushTransport(): PushTransport | null {
  // Local test runs only: accepts everything except endpoints marked "gone".
  if (!isHosted() && process.env.PUSH_TRANSPORT === "stub") {
    return async (subscription) => (subscription.endpoint.includes("gone") ? "gone" : "sent");
  }
  const keys = vapidKeys();
  if (!keys) return null;
  return async (subscription, message) => {
    try {
      await webpush.sendNotification(subscription, JSON.stringify(message), {
        vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
        TTL: 3_600,
        urgency: "high",
        timeout: 8_000,
      });
      return "sent";
    } catch (error) {
      const status = error instanceof webpush.WebPushError ? error.statusCode : 0;
      // 404 and 410: the browser dropped this subscription.
      return status === 404 || status === 410 ? "gone" : "failed";
    }
  };
}
