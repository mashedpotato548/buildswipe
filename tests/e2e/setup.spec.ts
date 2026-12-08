import { expect, test } from "@playwright/test";

/**
 * The second server of playwright.config.ts: the same build with nothing
 * configured, as on the day of the first deployment.
 */
const BARE = process.env.E2E_BARE_URL!;

test.describe("the setup checklist of a new deployment", () => {
  test("lists what is missing and makes the keys in the browser", async ({ page }) => {
    await page.goto(`${BARE}/setup`);
    for (const item of ["auth", "database", "push", "secret", "github", "sandbox", "ai", "storage"]) {
      await expect(page.getByTestId(`setup-${item}`)).toHaveAttribute("data-ready", "false");
    }
    const sent: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") sent.push(request.url());
    });
    await page.getByTestId("generate-keys").click();
    await expect(page.getByTestId("env-NEXT_PUBLIC_VAPID_PUBLIC_KEY")).toHaveText(/^[A-Za-z0-9_-]{87}$/);
    await expect(page.getByTestId("env-VAPID_PRIVATE_KEY")).toHaveText(/^[A-Za-z0-9_-]{43}$/);
    await expect(page.getByTestId("env-APP_SECRET")).toHaveText(/^[A-Za-z0-9_-]{43}$/);
    await expect(page.getByTestId("env-APP_URL")).toHaveText(BARE);
    // Made here, shown once, sent nowhere.
    expect(sent).toEqual([]);
  });

  test("creates the GitHub App through GitHub and shows its settings once", async ({ page }) => {
    await page.goto(`${BARE}/setup`);
    await page.getByTestId("create-github-app").click();
    await expect(page).toHaveURL(`${BARE}/setup/github`);
    await expect(page.getByTestId("github-app-result")).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("env-GITHUB_APP_ID")).toHaveText("987654");
    await expect(page.getByTestId("env-GITHUB_APP_SLUG")).toHaveText("buildswipe-created");
    await expect(page.getByTestId("env-GITHUB_WEBHOOK_SECRET")).toHaveText("created-webhook-secret");
    // One line, ready to paste.
    await expect(page.getByTestId("env-GITHUB_APP_PRIVATE_KEY")).toHaveText(/^-----BEGIN RSA PRIVATE KEY-----\\nFAKEKEYLINE1\\n/);

    // The one-time code is gone from the address, and reloading shows nothing again.
    await page.reload();
    await expect(page.getByTestId("github-app-result")).toHaveAttribute("data-state", "failed");
    await expect(page.getByTestId("env-GITHUB_APP_ID")).toHaveCount(0);
  });

  test("a return this browser did not start is refused", async ({ page, request }) => {
    await page.goto(`${BARE}/setup/github?code=${"a".repeat(24)}&state=${"b".repeat(32)}`);
    await expect(page.getByTestId("github-app-result")).toHaveAttribute("data-state", "failed");
    // And a code GitHub never issued gets nothing.
    const response = await request.post(`${BARE}/api/setup/github-app`, { data: { code: "a".repeat(24) } });
    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid" });
  });

  test("the setup pages disappear once everything is configured", async ({ page, request }) => {
    await page.goto("/setup");
    await expect(page.getByTestId("not-found")).toBeVisible();
    await page.goto("/setup/github");
    await expect(page.getByTestId("not-found")).toBeVisible();
    expect((await request.post("/api/setup/github-app", { data: { code: "a".repeat(24) } })).status()).toBe(404);
  });
});
