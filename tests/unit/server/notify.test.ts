import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { PushMessage } from "@/features/notifications/plan";
import { notifications, pushSubscriptions } from "@/server/db/schema";
import type { Db } from "@/server/db/types";
import { AppError } from "@/server/errors";
import { acceptInvitation, inviteMember } from "@/server/services/invitations";
import { notifyReviewers, notifyUser } from "@/server/services/notify";
import { createOrg } from "@/server/services/orgs";
import {
  deletePushSubscription,
  getNotificationPrefs,
  MAX_SUBSCRIPTIONS_PER_USER,
  saveNotificationPrefs,
  savePushSubscription,
  type PushTransport,
} from "@/server/services/push";
import { requireScope, type Viewer } from "@/server/tenant";
import { addUser, createTestDb } from "../../support/test-db";

const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
const keys = { p256dh: "BPk_public-key", auth: "auth-secret" };

describe("sending notifications", () => {
  let db: Db;
  let close: () => Promise<void>;
  let sent: Array<{ endpoint: string; message: PushMessage }>;
  let transport: PushTransport;
  let vera: Viewer;
  let orgId: string;

  beforeEach(async () => {
    ({ db, close } = await createTestDb());
    sent = [];
    transport = async (subscription, message) => {
      if (subscription.endpoint.includes("gone")) return "gone";
      if (subscription.endpoint.includes("down")) throw new Error("push service unreachable");
      sent.push({ endpoint: subscription.endpoint, message });
      return "sent";
    };
    vera = await addUser(db, "vera");
    orgId = (await createOrg(db, vera, "Acme")).id;
    await savePushSubscription(db, vera, { endpoint: endpoint("vera-phone"), keys }, "Pixel");
  });
  afterEach(() => close());

  const card = (id: string, title = "CSV export") => ({ kind: "card.new" as const, cardId: id, title });
  const noon = new Date("2026-12-07T12:00:00Z");

  it("pushes a new card to the person's devices", async () => {
    const result = await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c1") }, noon);
    expect(result).toEqual({ sent: 1, heldBack: null });
    expect(sent).toEqual([
      {
        endpoint: endpoint("vera-phone"),
        message: {
          title: "New card: CSV export",
          body: "Open your deck to review it.",
          url: "/w/acme/deck?card=c1",
          tag: "deck:acme",
        },
      },
    ]);
  });

  it("never announces the same change twice", async () => {
    await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c1") }, noon);
    const again = await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c1") }, noon);
    expect(again).toEqual({ sent: 0, heldBack: "duplicate" });
    expect(sent).toHaveLength(1);
  });

  it("groups cards arriving within a minute, and starts over after it", async () => {
    await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c1") }, noon);
    await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c2", "Filters") }, new Date(noon.getTime() + 20_000));
    await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c3", "Invoices") }, new Date(noon.getTime() + 40_000));
    await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c4", "Later") }, new Date(noon.getTime() + 180_000));
    expect(sent.map((entry) => entry.message.title)).toEqual([
      "New card: CSV export",
      "2 new cards",
      "3 new cards",
      "New card: Later",
    ]);
    // All share one tag, so the phone shows a single, updated notification.
    expect(new Set(sent.map((entry) => entry.message.tag))).toEqual(new Set(["deck:acme"]));
  });

  it("stays silent during quiet hours and when paused, but still records the notification", async () => {
    await saveNotificationPrefs(db, vera, { push: true, quietStart: 22 * 60, quietEnd: 7 * 60, timeZone: "Europe/Paris" });
    const night = new Date("2026-12-07T23:00:00Z");
    expect(await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c1") }, night)).toEqual({
      sent: 0,
      heldBack: "quiet",
    });
    await saveNotificationPrefs(db, vera, { push: false, quietStart: null, quietEnd: null, timeZone: "UTC" });
    expect(await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c2") }, noon)).toEqual({
      sent: 0,
      heldBack: "off",
    });
    expect(sent).toEqual([]);
    const recorded = await db.select().from(notifications).where(eq(notifications.userId, vera.id));
    expect(recorded.map((row) => row.heldBack).sort()).toEqual(["off", "quiet"]);
  });

  it("forgets a device that unsubscribed and survives one that is unreachable", async () => {
    await savePushSubscription(db, vera, { endpoint: endpoint("gone-tablet"), keys }, null);
    await savePushSubscription(db, vera, { endpoint: endpoint("down-laptop"), keys }, null);
    const result = await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c1") }, noon);
    expect(result).toEqual({ sent: 1, heldBack: null });
    const left = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, vera.id));
    expect(left.map((row) => row.endpoint).sort()).toEqual([endpoint("down-laptop"), endpoint("vera-phone")]);
  });

  it("reports when there is nothing to push to", async () => {
    await deletePushSubscription(db, vera, endpoint("vera-phone"));
    expect(await notifyUser(db, transport, { userId: vera.id, orgId, event: card("c1") }, noon)).toEqual({
      sent: 0,
      heldBack: "noDevice",
    });
    // And when push keys are not configured at all.
    await savePushSubscription(db, vera, { endpoint: endpoint("vera-phone"), keys }, null);
    expect(await notifyUser(db, null, { userId: vera.id, orgId, event: card("c2") }, noon)).toEqual({
      sent: 0,
      heldBack: "noDevice",
    });
  });

  it("tells Validators and Admins about a new card, never Requesters, never another company", async () => {
    const admin = await requireScope(db, vera, "acme");
    const people: Record<string, Viewer> = {};
    for (const [handle, role] of [["val", "validator"], ["req", "requester"]] as const) {
      people[handle] = await addUser(db, handle);
      await acceptInvitation(db, people[handle]!, (await inviteMember(db, admin, { email: people[handle]!.email, role })).id);
      await savePushSubscription(db, people[handle]!, { endpoint: endpoint(`${handle}-phone`), keys }, null);
    }
    const outsider = await addUser(db, "outsider");
    await createOrg(db, outsider, "Globex");
    await savePushSubscription(db, outsider, { endpoint: endpoint("outsider-phone"), keys }, null);

    await notifyReviewers(db, transport, { orgId, event: card("c1") }, noon);
    expect(sent.map((entry) => entry.endpoint).sort()).toEqual([endpoint("val-phone"), endpoint("vera-phone")]);
  });
});

describe("devices and preferences", () => {
  let db: Db;
  let close: () => Promise<void>;
  let vera: Viewer;
  const invalid = (error: unknown) => error instanceof AppError && error.code === "invalid";

  beforeEach(async () => {
    ({ db, close } = await createTestDb());
    vera = await addUser(db, "vera");
  });
  afterEach(() => close());

  it("refuses an endpoint that is not a browser push service", async () => {
    await expect(savePushSubscription(db, vera, { endpoint: "https://internal.example/hook", keys }, null)).rejects.toSatisfy(invalid);
    await expect(
      savePushSubscription(db, vera, { endpoint: endpoint("x"), keys: { p256dh: "not base64 !", auth: "a" } }, null),
    ).rejects.toSatisfy(invalid);
  });

  it("moves a shared device to whoever enabled it last, and keeps only the latest devices", async () => {
    const omar = await addUser(db, "omar");
    await savePushSubscription(db, vera, { endpoint: endpoint("family-tablet"), keys }, null);
    await savePushSubscription(db, omar, { endpoint: endpoint("family-tablet"), keys }, null);
    expect((await getNotificationPrefs(db, vera)).devices).toBe(0);
    expect((await getNotificationPrefs(db, omar)).devices).toBe(1);

    const start = new Date("2026-12-07T10:00:00Z").getTime();
    for (let i = 0; i < MAX_SUBSCRIPTIONS_PER_USER + 3; i += 1) {
      await savePushSubscription(db, vera, { endpoint: endpoint(`device-${i}`), keys }, null, new Date(start + i * 1000));
    }
    const rows = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, vera.id));
    expect(rows).toHaveLength(MAX_SUBSCRIPTIONS_PER_USER);
    expect(rows.some((row) => row.endpoint === endpoint("device-0"))).toBe(false);
  });

  it("only lets someone remove their own device", async () => {
    const omar = await addUser(db, "omar");
    await savePushSubscription(db, vera, { endpoint: endpoint("vera-phone"), keys }, null);
    await deletePushSubscription(db, omar, endpoint("vera-phone"));
    expect((await getNotificationPrefs(db, vera)).devices).toBe(1);
  });

  it("validates quiet hours and the time zone", async () => {
    await saveNotificationPrefs(db, vera, { push: true, quietStart: 1320, quietEnd: 420, timeZone: "Europe/Paris" });
    expect(await getNotificationPrefs(db, vera)).toMatchObject({ push: true, quietStart: 1320, quietEnd: 420, timeZone: "Europe/Paris" });
    for (const bad of [
      { push: true, quietStart: 1440, quietEnd: 0, timeZone: "UTC" },
      { push: true, quietStart: 10, quietEnd: null, timeZone: "UTC" },
      { push: true, quietStart: 1.5, quietEnd: 3, timeZone: "UTC" },
      { push: true, quietStart: null, quietEnd: null, timeZone: "Mars/Olympus" },
    ]) {
      await expect(saveNotificationPrefs(db, vera, bad)).rejects.toSatisfy(invalid);
    }
  });
});
