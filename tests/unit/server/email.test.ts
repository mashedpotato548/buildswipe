import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emailFor, type EmailMessage } from "@/features/notifications/email";
import type { Db } from "@/server/db/types";
import { createResendSender, getEmailSender, type EmailSender } from "@/server/email";
import { notifyUser } from "@/server/services/notify";
import { createOrg } from "@/server/services/orgs";
import { saveNotificationPrefs, savePushSubscription, type PushTransport } from "@/server/services/push";
import type { Viewer } from "@/server/tenant";
import { addUser, createTestDb } from "../../support/test-db";

type Received = { path: string; method: string; authorization: string | undefined; idempotencyKey: string | undefined; body: Record<string, unknown> };

/**
 * E-mail as a complement to push (PROMPT_MVP §6.11), through Resend's
 * official kit against a stand-in for its API. What these tests cannot prove
 * is Resend itself: the real key, the verified sender domain, delivery.
 */
describe("e-mail (optional)", () => {
  let server: Server;
  let baseUrl: string;
  let received: Received[];
  let answer: { status: number; body: unknown };

  beforeAll(async () => {
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        received.push({
          path: request.url ?? "",
          method: request.method ?? "",
          authorization: request.headers.authorization,
          idempotencyKey: request.headers["idempotency-key"] as string | undefined,
          body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>,
        });
        response.writeHead(answer.status, { "content-type": "application/json" });
        response.end(JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
  beforeEach(() => {
    received = [];
    answer = { status: 200, body: { id: "email_123" } };
  });
  afterEach(() => vi.unstubAllEnvs());

  const message: EmailMessage = { subject: "BuildSwipe: Merged", text: "Merged\n\nOpen it: https://app.test/w/acme/requests/1" };

  it("sends one plain-text e-mail through Resend, with our key and an idempotency key", async () => {
    const send = createResendSender({ apiKey: "re_test_key", from: "BuildSwipe <notifications@example.com>", baseUrl });
    expect(await send("rita@example.com", message, "notification-1")).toBe("sent");
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ path: "/emails", method: "POST", authorization: "Bearer re_test_key", idempotencyKey: "notification-1" });
    expect(received[0]!.body).toEqual({ from: "BuildSwipe <notifications@example.com>", to: "rita@example.com", subject: message.subject, text: message.text });
  });

  it("a refusal or an unreachable service is a failure, never an exception", async () => {
    answer = { status: 422, body: { statusCode: 422, name: "validation_error", message: "Invalid `from` field." } };
    const send = createResendSender({ apiKey: "re_test_key", from: "nobody", baseUrl });
    expect(await send("rita@example.com", message, "notification-2")).toBe("failed");
    const lost = createResendSender({ apiKey: "re_test_key", from: "a@example.com", baseUrl: "http://127.0.0.1:9" });
    expect(await lost("rita@example.com", message, "notification-3")).toBe("failed");
  });

  it("is off unless both the key and the sender address are set, and its stand-in is ignored when hosted", () => {
    expect(getEmailSender()).toBeNull();
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    expect(getEmailSender()).toBeNull();
    vi.stubEnv("EMAIL_FROM", "BuildSwipe <notifications@example.com>");
    expect(getEmailSender()).not.toBeNull();
  });

  it("writes the e-mail as text, with a link to our own site only", () => {
    const mail = emailFor({ title: "New card: Export\r\nBcc: someone@evil.test <b>x</b>", body: "Open your deck to review it.", url: "/w/acme/deck?card=1" }, "https://app.test/");
    // One line: a title cannot add a header; markup stays text.
    expect(mail.subject).toBe("BuildSwipe: New card: Export Bcc: someone@evil.test <b>x</b>");
    expect(mail.text).toContain("Open it: https://app.test/w/acme/deck?card=1");
    expect(mail.text).toContain("Turn them off in Settings.");
    for (const odd of ["https://evil.test/x", "//evil.test/x", "javascript:alert(1)"]) {
      expect(emailFor({ title: "T", body: "B", url: odd }, "https://app.test").text).toContain("Open it: https://app.test/\n");
    }
    expect(emailFor({ title: "x".repeat(400), body: "B", url: "/" }, "https://app.test").subject.length).toBeLessThanOrEqual(162);
  });

  describe("with notifications", () => {
    let db: Db;
    let close: () => Promise<void>;
    let vera: Viewer;
    let orgId: string;
    let mails: Array<{ to: string; message: EmailMessage; key: string }>;
    let email: EmailSender;
    const push: PushTransport = async () => "sent";
    const noon = new Date("2026-12-07T12:00:00Z");
    const card = (id: string, title = "CSV export") => ({ kind: "card.new" as const, cardId: id, title });

    beforeEach(async () => {
      ({ db, close } = await createTestDb());
      vera = await addUser(db, "vera");
      orgId = (await createOrg(db, vera, "Acme")).id;
      mails = [];
      email = async (to, sent, key) => {
        mails.push({ to, message: sent, key });
        return "sent";
      };
    });
    afterEach(() => close());
    const channels = () => ({ push, email, appUrl: "https://app.test" });

    it("an e-mail goes with the notification, even to someone with no device, once per change", async () => {
      const first = await notifyUser(db, channels(), { userId: vera.id, orgId, event: card("c1") }, noon);
      expect(first).toEqual({ sent: 0, heldBack: "noDevice", emailed: true });
      expect(mails).toHaveLength(1);
      expect(mails[0]).toMatchObject({ to: vera.email, message: { subject: "BuildSwipe: New card: CSV export" } });
      expect(mails[0]!.message.text).toContain("https://app.test/w/acme/deck?card=c1");
      // The idempotency key is the notification's own id.
      expect(mails[0]!.key).toMatch(/^[0-9a-f-]{36}$/);

      expect(await notifyUser(db, channels(), { userId: vera.id, orgId, event: card("c1") }, noon)).toEqual({ sent: 0, heldBack: "duplicate" });
      expect(mails).toHaveLength(1);
    });

    it("a burst of cards is one e-mail; the push still says how many", async () => {
      await savePushSubscription(db, vera, { endpoint: "https://fcm.googleapis.com/fcm/send/vera", keys: { p256dh: "BPk_public-key", auth: "auth-secret" } }, "Pixel");
      await notifyUser(db, channels(), { userId: vera.id, orgId, event: card("c1") }, noon);
      const second = await notifyUser(db, channels(), { userId: vera.id, orgId, event: card("c2") }, new Date(noon.getTime() + 20_000));
      expect(second).toEqual({ sent: 1, heldBack: null, emailed: false });
      expect(mails).toHaveLength(1);
      // After the minute, the next card is announced by e-mail again.
      await notifyUser(db, channels(), { userId: vera.id, orgId, event: card("c3") }, new Date(noon.getTime() + 120_000));
      expect(mails).toHaveLength(2);
    });

    it("no e-mail when notifications are off, during quiet hours, or for the test notification", async () => {
      await notifyUser(db, channels(), { userId: vera.id, orgId, event: { kind: "test", nonce: "n1" } }, noon);
      expect(mails).toHaveLength(0);
      await saveNotificationPrefs(db, vera, { push: true, quietStart: 11 * 60, quietEnd: 13 * 60, timeZone: "UTC" });
      expect(await notifyUser(db, channels(), { userId: vera.id, orgId, event: card("c1") }, noon)).toMatchObject({ heldBack: "quiet" });
      await saveNotificationPrefs(db, vera, { push: false, quietStart: null, quietEnd: null, timeZone: "UTC" });
      expect(await notifyUser(db, channels(), { userId: vera.id, orgId, event: card("c2") }, noon)).toMatchObject({ heldBack: "off" });
      expect(mails).toHaveLength(0);
    });

    it("an e-mail that fails changes nothing else", async () => {
      await savePushSubscription(db, vera, { endpoint: "https://fcm.googleapis.com/fcm/send/vera", keys: { p256dh: "BPk_public-key", auth: "auth-secret" } }, "Pixel");
      const broken: EmailSender = async () => {
        throw new Error("mail service unreachable");
      };
      expect(await notifyUser(db, { push, email: broken, appUrl: "https://app.test" }, { userId: vera.id, orgId, event: card("c1") }, noon)).toEqual({ sent: 1, heldBack: null, emailed: false });
      // Without e-mail configured, the answer is what it always was.
      expect(await notifyUser(db, push, { userId: vera.id, orgId, event: card("c2") }, new Date(noon.getTime() + 300_000))).toEqual({ sent: 1, heldBack: null });
    });
  });
});
