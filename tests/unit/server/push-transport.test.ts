import { afterEach, describe, expect, it, vi } from "vitest";
import * as webpush from "web-push";

const subscription = () => {
  // A real-looking subscription: the library encrypts the payload with these keys before sending.
  const device = webpush.generateVAPIDKeys();
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/unit-test-not-a-device",
    keys: { p256dh: device.publicKey, auth: Buffer.from("0123456789abcdef").toString("base64url") },
  };
};
const message = { title: "t", body: "b", url: "/", tag: "x" };

describe("push transport", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("is absent until the notification keys are configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    vi.stubEnv("PUSH_TRANSPORT", "");
    const { getPushTransport } = await import("@/server/push-transport");
    expect(getPushTransport()).toBeNull();
  });

  it("signs and sends with our own keys, and reports a failure instead of throwing", async () => {
    const pair = webpush.generateVAPIDKeys();
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", pair.publicKey);
    vi.stubEnv("VAPID_PRIVATE_KEY", pair.privateKey);
    vi.stubEnv("VAPID_SUBJECT", "https://buildswipe.example");
    vi.stubEnv("PUSH_TRANSPORT", "");
    const { getPushTransport } = await import("@/server/push-transport");
    const transport = getPushTransport();
    expect(transport).not.toBeNull();
    // No such device exists: the push service refuses, or cannot be reached from here.
    expect(["failed", "gone"]).toContain(await transport!(subscription(), message));
  });

  it("ignores the test stub on a hosted deployment", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("PUSH_TRANSPORT", "stub");
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    const { getPushTransport } = await import("@/server/push-transport");
    expect(getPushTransport()).toBeNull();
  });
});

describe("test sign-in can never work on a hosted deployment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("is honoured locally with a long secret only", async () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "");
    vi.stubEnv("CLERK_SECRET_KEY", "");
    vi.stubEnv("E2E_AUTH_SECRET", "s".repeat(32));
    const env = await import("@/server/env");
    expect(env.authMode()).toBe("test");
    vi.stubEnv("E2E_AUTH_SECRET", "short");
    expect(env.authMode()).toBe("none");
  });

  it("is ignored on Vercel even if the secret is set", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "");
    vi.stubEnv("CLERK_SECRET_KEY", "");
    vi.stubEnv("E2E_AUTH_SECRET", "s".repeat(32));
    const env = await import("@/server/env");
    expect(env.testAuthSecret()).toBeNull();
    expect(env.authMode()).toBe("none");
  });

  it("gives way to the real sign-in as soon as its keys exist", async () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_example");
    vi.stubEnv("CLERK_SECRET_KEY", "sk_test_example");
    vi.stubEnv("E2E_AUTH_SECRET", "s".repeat(32));
    const env = await import("@/server/env");
    expect(env.authMode()).toBe("clerk");
  });
});
