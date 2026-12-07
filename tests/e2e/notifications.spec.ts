import { expect, test, type Page } from "@playwright/test";
import { createWorkspaceByApi, person, signIn } from "./support/session";

/**
 * The browser's push service is not reachable from a test, so the two calls
 * that talk to it are replaced; everything else (permission, service worker,
 * our server, the settings) is the real thing.
 */
async function fakePushService(page: Page, endpoint: string) {
  await page.addInitScript((url) => {
    // A browser without a screen always answers "denied": play the person who taps "Allow".
    let permission: NotificationPermission = "default";
    const asked = { count: 0 };
    Object.defineProperty(window, "__permissionPrompts", { get: () => asked.count });
    Object.defineProperty(Notification, "permission", { get: () => permission });
    Notification.requestPermission = async () => {
      asked.count += 1;
      permission = "granted";
      return permission;
    };
    let current: unknown = null;
    const subscription = {
      endpoint: url,
      toJSON: () => ({ endpoint: url, expirationTime: null, keys: { p256dh: "BPk_public-key", auth: "auth-secret" } }),
      unsubscribe: async () => {
        current = null;
        return true;
      },
    };
    PushManager.prototype.subscribe = async () => {
      current = subscription;
      return subscription as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () => current as PushSubscription | null;
  }, endpoint);
}

async function openSettings(page: Page, slug: string) {
  await page.goto(`/w/${slug}/settings`);
  await expect(page.getByTestId("push-panel")).not.toHaveAttribute("data-push", "checking");
}

test.describe("notifications", () => {
  test("are enabled by a tap, tested, and turned off again", async ({ page, context, request, baseURL }) => {
    const validator = person("validator");
    await signIn(context, validator, baseURL!);
    const slug = await createWorkspaceByApi(request, validator, "Acme");
    await fakePushService(page, `https://fcm.googleapis.com/fcm/send/${validator.handle}`);

    await openSettings(page, slug);
    // Nothing is asked before the tap.
    await expect(page.getByTestId("push-panel")).toHaveAttribute("data-push", "off");
    expect(await page.evaluate(() => (window as unknown as { __permissionPrompts: number }).__permissionPrompts)).toBe(0);
    await page.getByTestId("push-enable").click();
    await expect(page.getByTestId("push-panel")).toHaveAttribute("data-push", "on");
    await expect(page.getByText("On for this device")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __permissionPrompts: number }).__permissionPrompts)).toBe(1);

    await page.getByTestId("push-test").click();
    await expect(page.getByTestId("push-test-result")).toHaveText("Sent. It should arrive in a few seconds.");

    await page.getByTestId("push-disable").click();
    await expect(page.getByTestId("push-panel")).toHaveAttribute("data-push", "off");
    // The device is forgotten on the server: a test now reaches nothing.
    const afterwards = await page.request.post("/api/me/push-test");
    expect(await afterwards.json()).toMatchObject({ sent: 0, heldBack: "noDevice" });
  });

  test("a device that unsubscribed on its side is forgotten", async ({ page, context, request, baseURL }) => {
    const validator = person("validator");
    await signIn(context, validator, baseURL!);
    const slug = await createWorkspaceByApi(request, validator, "Acme");
    await fakePushService(page, `https://fcm.googleapis.com/fcm/send/gone-${validator.handle}`);

    await openSettings(page, slug);
    await page.getByTestId("push-enable").click();
    await expect(page.getByTestId("push-panel")).toHaveAttribute("data-push", "on");
    await page.getByTestId("push-test").click();
    await expect(page.getByTestId("push-test-result")).toHaveText(
      "Not sent. Enable notifications on this device first.",
    );
  });

  test("quiet hours and the pause are saved for the person", async ({ page, context, request, baseURL }) => {
    const validator = person("validator");
    await signIn(context, validator, baseURL!);
    const slug = await createWorkspaceByApi(request, validator, "Acme");

    await openSettings(page, slug);
    await expect(page.getByTestId("push-master")).toBeChecked();
    await expect(page.getByTestId("quiet-toggle")).not.toBeChecked();
    await page.getByTestId("quiet-toggle").check();
    await expect(page.getByTestId("prefs-saved")).toHaveText("Saved");
    await page.getByTestId("quiet-from").fill("21:30");
    await page.getByTestId("quiet-to").fill("06:45");
    await expect(page.getByTestId("prefs-saved")).toHaveText("Saved");

    await page.reload();
    await expect(page.getByTestId("quiet-toggle")).toBeChecked();
    await expect(page.getByTestId("quiet-from")).toHaveValue("21:30");
    await expect(page.getByTestId("quiet-to")).toHaveValue("06:45");

    await page.getByTestId("push-master").uncheck();
    await expect(page.getByText("Paused for all your devices.")).toBeVisible();
    await expect(page.getByTestId("prefs-saved")).toHaveText("Saved");
    await page.reload();
    await expect(page.getByTestId("push-master")).not.toBeChecked();
    const paused = await page.request.post("/api/me/push-test");
    expect(await paused.json()).toMatchObject({ sent: 0, heldBack: "off" });
  });

  test("a blocked permission explains how to allow it again", async ({ page, context, request, baseURL }) => {
    const validator = person("validator");
    await signIn(context, validator, baseURL!);
    const slug = await createWorkspaceByApi(request, validator, "Acme");
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "denied" });
    });
    await openSettings(page, slug);
    await expect(page.getByTestId("push-denied")).toContainText("Notifications are blocked");
    await expect(page.getByTestId("push-enable")).toHaveCount(0);
  });

  test("the service worker is served fresh, with its own strict policy", async ({ request }) => {
    const response = await request.get("/sw.js");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/javascript");
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["content-security-policy"]).toContain("script-src 'self'");
    expect(await response.text()).toContain("notificationclick");
  });
});

test.describe("notifications on iPhone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  });

  test("in Safari, shows how to add the app to the Home Screen first", async ({ page, context, request, baseURL }) => {
    const validator = person("validator");
    await signIn(context, validator, baseURL!);
    const slug = await createWorkspaceByApi(request, validator, "Acme");
    await openSettings(page, slug);
    await expect(page.getByTestId("push-panel")).toHaveAttribute("data-push", "iosNeedsInstall");
    const steps = page.getByTestId("push-ios").getByRole("listitem");
    await expect(steps).toHaveText([
      /Open this page in Safari\./,
      /Tap Share\./,
      /Tap Add to Home Screen\./,
      /Open BuildSwipe from the Home Screen/,
    ]);
    // No permission prompt can be triggered from here.
    await expect(page.getByTestId("push-enable")).toHaveCount(0);
  });
});
