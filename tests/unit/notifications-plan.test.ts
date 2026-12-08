import { describe, expect, it } from "vitest";
import * as webpush from "web-push";
import {
  decideDelivery,
  formatClockMinutes,
  inQuietHours,
  isAllowedPushEndpoint,
  localMinutes,
  parseClock,
  planNotification,
} from "@/features/notifications/plan";
import { base64UrlToBytes, isIos, pushSupport, type PushFacts } from "@/features/notifications/platform";
import { generateVapidPair } from "@/features/notifications/vapid";

describe("what a notification says (PROMPT_MVP §6.11)", () => {
  const context = { orgSlug: "acme", recentSameKind: 0 };

  it("announces a new card to the Validator and opens that card", () => {
    expect(planNotification({ kind: "card.new", cardId: "c 1", title: "CSV export" }, context)).toEqual({
      title: "New card: CSV export",
      body: "Open your deck to review it.",
      url: "/w/acme/deck?card=c%201",
      tag: "deck:acme",
      dedupeKey: "card.new:c 1",
    });
  });

  it("groups cards that arrive within a minute into one notification", () => {
    const second = planNotification(
      { kind: "card.new", cardId: "c2", title: "Filters" },
      { orgSlug: "acme", recentSameKind: 1 },
    );
    expect(second.title).toBe("2 new cards");
    expect(second.body).toBe("Latest: Filters");
    expect(second.url).toBe("/w/acme/deck");
    // Same tag as the first: on the phone, it replaces it instead of piling up.
    expect(second.tag).toBe("deck:acme");
    expect(second.dedupeKey).toBe("card.new:c2");
  });

  it("uses the four requester messages word for word", () => {
    const titles = (["request.ready", "request.qaFailed", "request.merged", "request.rejected"] as const).map(
      (kind) => planNotification({ kind, requestId: "r1", title: "CSV export" }, context),
    );
    expect(titles.map((planned) => planned.title)).toEqual(["Ready to review", "QA failed", "Merged", "Rejected"]);
    expect(titles.every((planned) => planned.url === "/w/acme/requests/r1" && planned.body === "CSV export")).toBe(true);
    // One per state change: each state has its own key, the same state never twice.
    expect(new Set(titles.map((planned) => planned.dedupeKey)).size).toBe(4);
  });

  it("tells the Requester when the Validator asks for changes, once per round", () => {
    const first = planNotification({ kind: "request.changes", requestId: "r1", title: "CSV export", round: 1 }, context);
    expect(first).toMatchObject({ title: "Changes requested", body: "CSV export", url: "/w/acme/requests/r1", tag: "request:r1" });
    const again = planNotification({ kind: "request.changes", requestId: "r1", title: "CSV export", round: 2 }, context);
    expect(again.dedupeKey).not.toBe(first.dedupeKey);
    // A request tested twice may fail twice: one "QA failed" per round.
    const failed = [0, 1].map((round) => planNotification({ kind: "request.qaFailed", requestId: "r1", title: "CSV export", round }, context).dedupeKey);
    expect(new Set(failed).size).toBe(2);
  });

  it("always links inside the app", () => {
    const planned = planNotification({ kind: "card.new", cardId: "//evil.example", title: "x" }, context);
    expect(planned.url.startsWith("/w/acme/deck?card=")).toBe(true);
  });
});

describe("quiet hours", () => {
  const night = { start: 22 * 60, end: 7 * 60, timeZone: "Europe/Paris" };
  const at = (iso: string) => new Date(iso);

  it("reads the clock in the person's time zone", () => {
    // Paris is UTC+1 in December.
    expect(localMinutes(at("2026-12-07T21:30:00Z"), "Europe/Paris")).toBe(22 * 60 + 30);
    expect(localMinutes(at("2026-12-07T21:30:00Z"), "UTC")).toBe(21 * 60 + 30);
    expect(localMinutes(at("2026-12-07T21:30:00Z"), "Not/AZone")).toBe(21 * 60 + 30);
  });

  it("handles a window that crosses midnight", () => {
    expect(inQuietHours(night, at("2026-12-07T21:30:00Z"))).toBe(true); // 22:30 local
    expect(inQuietHours(night, at("2026-12-08T03:00:00Z"))).toBe(true); // 04:00 local
    expect(inQuietHours(night, at("2026-12-08T06:00:00Z"))).toBe(false); // 07:00 local: over
    expect(inQuietHours(night, at("2026-12-08T12:00:00Z"))).toBe(false);
  });

  it("handles a window inside one day, and no window", () => {
    const lunch = { start: 12 * 60, end: 14 * 60, timeZone: "UTC" };
    expect(inQuietHours(lunch, at("2026-12-07T13:00:00Z"))).toBe(true);
    expect(inQuietHours(lunch, at("2026-12-07T14:00:00Z"))).toBe(false);
    expect(inQuietHours({ start: null, end: null, timeZone: "UTC" }, at("2026-12-07T13:00:00Z"))).toBe(false);
    expect(inQuietHours({ start: 60, end: 60, timeZone: "UTC" }, at("2026-12-07T01:00:00Z"))).toBe(false);
  });

  it("decides: off, quiet, or push — and a test always goes through", () => {
    const quietNow = at("2026-12-07T23:00:00Z");
    expect(decideDelivery({ push: false, ...night }, quietNow, "card.new")).toBe("off");
    expect(decideDelivery({ push: true, ...night }, quietNow, "card.new")).toBe("quiet");
    expect(decideDelivery({ push: true, ...night }, quietNow, "test")).toBe("push");
    expect(decideDelivery({ push: true, ...night }, at("2026-12-07T12:00:00Z"), "card.new")).toBe("push");
  });

  it("converts clock times", () => {
    expect(parseClock("22:30")).toBe(1350);
    expect(parseClock("00:00")).toBe(0);
    expect(parseClock("24:00")).toBeNull();
    expect(parseClock("7:5")).toBeNull();
    expect(formatClockMinutes(1350)).toBe("22:30");
    expect(formatClockMinutes(5)).toBe("00:05");
  });
});

describe("where our server agrees to send a push", () => {
  it("accepts the browsers' push services", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isAllowedPushEndpoint(endpoint), endpoint).toBe(true);
    }
  });

  it("refuses anything else, so it cannot be pointed at an address of someone's choice", () => {
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evil.example/fcm.googleapis.com",
      "https://user:pass@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/x",
      "not a url",
      `https://fcm.googleapis.com/${"a".repeat(1100)}`,
    ]) {
      expect(isAllowedPushEndpoint(endpoint), endpoint).toBe(false);
    }
  });
});

describe("what a device can do about notifications", () => {
  const android: PushFacts = {
    userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36",
    maxTouchPoints: 5,
    standalone: false,
    hasServiceWorker: true,
    hasPushManager: true,
    permission: "default",
  };
  const iphone: PushFacts = {
    ...android,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1",
    hasPushManager: false,
    permission: null,
  };

  it("asks on Android after a tap", () => {
    expect(pushSupport(android)).toBe("canAsk");
    expect(pushSupport({ ...android, permission: "granted" })).toBe("granted");
    expect(pushSupport({ ...android, permission: "denied" })).toBe("denied");
  });

  it("on iPhone, requires the Home Screen app first", () => {
    expect(pushSupport(iphone)).toBe("iosNeedsInstall");
    // Once opened from the Home Screen, the push API exists.
    expect(pushSupport({ ...iphone, standalone: true, hasPushManager: true, permission: "default" })).toBe("canAsk");
    // An old iOS without web push, even installed.
    expect(pushSupport({ ...iphone, standalone: true })).toBe("unsupported");
  });

  it("tells an iPad from a Mac", () => {
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15";
    expect(isIos({ userAgent: mac, maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: mac, maxTouchPoints: 0 })).toBe(false);
    expect(pushSupport({ ...android, userAgent: mac, maxTouchPoints: 0 })).toBe("canAsk");
  });

  it("says unsupported when the browser lacks the APIs", () => {
    expect(pushSupport({ ...android, hasServiceWorker: false })).toBe("unsupported");
    expect(pushSupport({ ...android, permission: null })).toBe("unsupported");
  });
});

describe("notification keys made on the setup page", () => {
  it("are a valid VAPID pair that the push library accepts", async () => {
    const pair = await generateVapidPair();
    expect(base64UrlToBytes(pair.publicKey)).toHaveLength(65);
    expect(base64UrlToBytes(pair.privateKey)).toHaveLength(32);
    expect(() => webpush.setVapidDetails("https://buildswipe.example", pair.publicKey, pair.privateKey)).not.toThrow();
    const headers = webpush.getVapidHeaders(
      "https://fcm.googleapis.com",
      "https://buildswipe.example",
      pair.publicKey,
      pair.privateKey,
      "aes128gcm",
    );
    expect(headers.Authorization).toMatch(/^vapid t=.+, k=.+/);
    const another = await generateVapidPair();
    expect(another.privateKey).not.toBe(pair.privateKey);
  });
});
