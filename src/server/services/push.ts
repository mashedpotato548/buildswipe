import { and, asc, eq, inArray } from "drizzle-orm";
import {
  isAllowedPushEndpoint,
  isTimeZone,
  type PushMessage,
} from "@/features/notifications/plan";
import { pushSubscriptions, users } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { consumeRate, RATE_RULES } from "../rate-limit";
import type { Viewer } from "../tenant";

export const MAX_SUBSCRIPTIONS_PER_USER = 8;

export type SubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

const BASE64URL = /^[A-Za-z0-9_-]+=*$/;

/** Remembers this device for the viewer. A device belongs to whoever enabled it last. */
export async function savePushSubscription(
  db: Db,
  viewer: Viewer,
  input: SubscriptionInput,
  userAgent: string | null,
  now = new Date(),
): Promise<void> {
  const { endpoint, keys } = input;
  const valid =
    isAllowedPushEndpoint(endpoint) &&
    keys.p256dh.length <= 200 &&
    keys.auth.length <= 100 &&
    BASE64URL.test(keys.p256dh) &&
    BASE64URL.test(keys.auth);
  if (!valid) throw new AppError("invalid");
  await consumeRate(db, `subscribePush:${viewer.id}`, RATE_RULES.subscribePush, now);

  await db.transaction(async (tx) => {
    await tx
      .insert(pushSubscriptions)
      .values({
        userId: viewer.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent: userAgent?.slice(0, 300) ?? null,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: { userId: viewer.id, p256dh: keys.p256dh, auth: keys.auth, createdAt: now },
      });
    // Keep the most recent devices only.
    const mine = await tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, viewer.id))
      .orderBy(asc(pushSubscriptions.createdAt));
    const extra = mine.slice(0, Math.max(0, mine.length - MAX_SUBSCRIPTIONS_PER_USER)).map((row) => row.id);
    if (extra.length > 0) await tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, extra));
  });
}

export async function deletePushSubscription(db: DbOrTx, viewer: Viewer, endpoint: string): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, viewer.id), eq(pushSubscriptions.endpoint, endpoint)));
}

export type NotificationPrefs = {
  push: boolean;
  quietStart: number | null;
  quietEnd: number | null;
  timeZone: string;
};

export async function getNotificationPrefs(db: DbOrTx, viewer: Viewer): Promise<NotificationPrefs & { devices: number }> {
  const [row] = await db
    .select({
      push: users.notifyPush,
      quietStart: users.quietStart,
      quietEnd: users.quietEnd,
      timeZone: users.timeZone,
    })
    .from(users)
    .where(eq(users.id, viewer.id))
    .limit(1);
  if (!row) throw new AppError("notFound");
  const devices = await db.$count(pushSubscriptions, eq(pushSubscriptions.userId, viewer.id));
  return { ...row, devices };
}

const isMinute = (value: number | null) =>
  value === null || (Number.isInteger(value) && value >= 0 && value < 1440);

export async function saveNotificationPrefs(db: DbOrTx, viewer: Viewer, prefs: NotificationPrefs): Promise<void> {
  const bothOrNeither = (prefs.quietStart === null) === (prefs.quietEnd === null);
  if (!isMinute(prefs.quietStart) || !isMinute(prefs.quietEnd) || !bothOrNeither || !isTimeZone(prefs.timeZone)) {
    throw new AppError("invalid");
  }
  await db
    .update(users)
    .set({
      notifyPush: prefs.push,
      quietStart: prefs.quietStart,
      quietEnd: prefs.quietEnd,
      timeZone: prefs.timeZone,
    })
    .where(eq(users.id, viewer.id));
}

/** How a message leaves our server. The real one speaks Web Push; tests pass their own. */
export type PushTransport = (
  subscription: SubscriptionInput,
  message: PushMessage,
) => Promise<"sent" | "gone" | "failed">;
