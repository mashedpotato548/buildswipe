import { and, eq, gt, inArray, ne } from "drizzle-orm";
import { can, ROLES } from "@/features/access/roles";
import {
  decideDelivery,
  GROUP_WINDOW_MS,
  planNotification,
  type NotificationEvent,
} from "@/features/notifications/plan";
import { emailFor } from "@/features/notifications/email";
import { mayDecideOn } from "@/features/repos/settings";
import { memberships, notifications, orgs, pushSubscriptions, users } from "../db/schema";
import type { Db } from "../db/types";
import type { EmailSender } from "../email";
import type { PushTransport } from "./push";

/**
 * How a person is reached: push, and e-mail as a complement when it is
 * configured (PROMPT_MVP §6.11). A push transport alone is accepted too.
 */
export type Channels = { push: PushTransport | null; email?: EmailSender | null; appUrl?: string };

function channelsOf(value: PushTransport | Channels | null): Channels {
  return typeof value === "function" ? { push: value } : (value ?? { push: null });
}

export type NotifyResult = {
  /** Devices that accepted the message. */
  sent: number;
  /** An e-mail was sent as well. */
  emailed?: boolean;
  /** Why nothing was pushed, when nothing was. */
  heldBack: "duplicate" | "off" | "quiet" | "noDevice" | "failed" | null;
};

/**
 * Tells one person about one event: at most once per state change, grouped
 * when cards arrive in a burst, silent during quiet hours. The notification
 * is always recorded, so the in-app list and badge do not depend on push.
 */
export async function notifyUser(
  db: Db,
  channels: PushTransport | Channels | null,
  input: { userId: string; orgId: string | null; event: NotificationEvent },
  now = new Date(),
): Promise<NotifyResult> {
  const { push: transport, email, appUrl } = channelsOf(channels);
  const [person] = await db
    .select({
      email: users.email,
      push: users.notifyPush,
      start: users.quietStart,
      end: users.quietEnd,
      timeZone: users.timeZone,
    })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  if (!person) return { sent: 0, heldBack: "noDevice" };

  let orgSlug: string | null = null;
  if (input.orgId) {
    const [org] = await db.select({ slug: orgs.slug }).from(orgs).where(eq(orgs.id, input.orgId)).limit(1);
    orgSlug = org?.slug ?? null;
  }

  const draft = planNotification(input.event, { orgSlug, recentSameKind: 0 });
  const delivery = decideDelivery(person, now, input.event.kind);

  // The unique (user, dedupe key) index is the guard: a second announcement
  // of the same change inserts nothing and stops here.
  const [recorded] = await db
    .insert(notifications)
    .values({
      orgId: input.orgId,
      userId: input.userId,
      kind: input.event.kind,
      dedupeKey: draft.dedupeKey,
      title: draft.title,
      body: draft.body,
      url: draft.url,
      heldBack: delivery === "push" ? null : delivery,
      createdAt: now,
    })
    .onConflictDoNothing({ target: [notifications.userId, notifications.dedupeKey] })
    .returning({ id: notifications.id });
  if (!recorded) return { sent: 0, heldBack: "duplicate" };
  if (delivery !== "push") return { sent: 0, heldBack: delivery };

  const recentSameKind = await db.$count(
    notifications,
    and(
      eq(notifications.userId, input.userId),
      eq(notifications.kind, input.event.kind),
      ne(notifications.id, recorded.id),
      gt(notifications.createdAt, new Date(now.getTime() - GROUP_WINDOW_MS)),
    ),
  );
  const planned = planNotification(input.event, { orgSlug, recentSameKind });
  const message = { title: planned.title, body: planned.body, url: planned.url, tag: planned.tag };

  // The e-mail follows the same rules as the push (off, quiet hours, once per change). A burst of
  // cards is one e-mail, the first: the deck it links to shows them all. It never blocks anything.
  const emailed =
    email && appUrl && input.event.kind !== "test" && recentSameKind === 0
      ? (await email(person.email, emailFor(planned, appUrl), recorded.id).catch(() => "failed" as const)) === "sent"
      : false;
  // Said only where e-mail exists, so a deployment without it answers as before.
  const mail = email ? { emailed } : {};

  const devices = await db
    .select({
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, input.userId));
  if (devices.length === 0 || !transport) {
    await db.update(notifications).set({ heldBack: "noDevice" }).where(eq(notifications.id, recorded.id));
    return { sent: 0, heldBack: "noDevice", ...mail };
  }

  const outcomes = await Promise.all(
    devices.map(async (device) => ({
      id: device.id,
      outcome: await transport(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        message,
      ).catch(() => "failed" as const),
    })),
  );
  const ok = outcomes.filter((entry) => entry.outcome === "sent").map((entry) => entry.id);
  const gone = outcomes.filter((entry) => entry.outcome === "gone").map((entry) => entry.id);
  // A device that unsubscribed is forgotten, so we stop writing to it.
  if (gone.length > 0) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  if (ok.length > 0) {
    await db.update(pushSubscriptions).set({ lastOkAt: now }).where(inArray(pushSubscriptions.id, ok));
    return { sent: ok.length, heldBack: null, ...mail };
  }
  await db.update(notifications).set({ heldBack: "failed" }).where(eq(notifications.id, recorded.id));
  return { sent: 0, heldBack: "failed", ...mail };
}

/**
 * Tells everyone who reviews the deck in this workspace (Validators and
 * Admins). `only` is a repository's list of allowed Validators: when there is
 * one, the others are not told about a card they cannot decide on.
 */
export async function notifyReviewers(
  db: Db,
  transport: PushTransport | Channels | null,
  input: { orgId: string; event: NotificationEvent; only?: readonly string[] | null },
  now = new Date(),
): Promise<NotifyResult[]> {
  const reviewerRoles = ROLES.filter((role) => can(role, "deck.view"));
  const reviewers = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.orgId, input.orgId), inArray(memberships.role, reviewerRoles)));
  return Promise.all(
    reviewers
      .filter((reviewer) => mayDecideOn(input.only, reviewer.userId))
      .map((reviewer) =>
        notifyUser(db, transport, { userId: reviewer.userId, orgId: input.orgId, event: input.event }, now),
      ),
  );
}
