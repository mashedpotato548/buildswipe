import { expect, test } from "@playwright/test";
import { TOP_CARD } from "./helpers";

test.describe("design page", () => {
  test("shows every token in light and in dark, side by side", async ({ page }) => {
    await page.goto("/design");
    const light = page.getByTestId("theme-light");
    const dark = page.getByTestId("theme-dark");
    await expect(light).toHaveCSS("background-color", "rgb(250, 250, 249)");
    await expect(dark).toHaveCSS("background-color", "rgb(12, 10, 9)");
    await expect(light).toHaveCSS("color", "rgb(12, 10, 9)");
    await expect(dark).toHaveCSS("color", "rgb(250, 250, 249)");
    for (const token of ["bg", "surface", "line", "text", "muted", "positive", "negative", "caution"]) {
      await expect(light.getByText(token, { exact: true })).toBeVisible();
    }
    await expect(light.getByText("#15803D")).toBeVisible();
    await expect(dark.getByText("#4ADE80")).toBeVisible();
  });

  test("uses the two product typefaces and one corner radius", async ({ page }) => {
    await page.goto("/design");
    const heading = page.getByRole("heading", { level: 1, name: "Design system" });
    await expect(heading).toHaveCSS("font-family", /Instrument Sans/);
    await expect(heading).toHaveCSS("font-size", "28px");
    await expect(heading).toHaveCSS("font-weight", "600");
    const mono = page.getByText("src/app/customers/page.tsx +18 −3").first();
    await expect(mono).toHaveCSS("font-family", /JetBrains Mono/);
    await expect(page.getByTestId("theme-light")).toHaveCSS("border-radius", "12px");
  });
});

test.describe("dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("follows the system automatically", async ({ page }) => {
    await page.goto("/deck");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(12, 10, 9)");
    const card = page.locator(`${TOP_CARD} > div`).first();
    await expect(card).toHaveCSS("background-color", "rgb(23, 21, 20)");
    // The primary button flips to light on dark.
    await expect(page.getByTestId("action-merge")).toHaveCSS("background-color", "rgb(250, 250, 249)");
  });
});

test.describe("installable app", () => {
  test("serves a manifest with icons and opens on the deck", async ({ page, request }) => {
    await page.goto("/deck");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBeTruthy();
    const manifest = await (await request.get(href!)).json();
    expect(manifest).toMatchObject({ name: "Atlas", display: "standalone", start_url: "/deck" });
    for (const icon of manifest.icons as Array<{ src: string }>) {
      const response = await request.get(icon.src);
      expect(response.status(), icon.src).toBe(200);
      expect(response.headers()["content-type"]).toContain("image/png");
    }
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("the home page opens the deck", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/deck$/);
  });

  test("the deck never scrolls the page", async ({ page }) => {
    await page.goto("/deck");
    await expect(page.locator(TOP_CARD)).toBeVisible();
    const overflows = await page.evaluate(
      () => document.documentElement.scrollHeight > window.innerHeight + 1,
    );
    expect(overflows).toBe(false);
    await expect(page.locator("html")).toHaveCSS("overscroll-behavior", "none");
  });
});

test.describe("decision endpoint (sample)", () => {
  const valid = { id: "decision-0001", cardId: "demo-csv-export", action: "merge" };
  const post = (
    request: import("@playwright/test").APIRequestContext,
    data: Record<string, unknown>,
    key = String(data.id),
  ) => request.post("/api/demo/decisions", { data, headers: { "Idempotency-Key": key } });

  test("accepts a well-formed decision", async ({ request }) => {
    expect((await post(request, valid)).status()).toBe(200);
  });

  test("refuses unknown actions, missing reasons and mismatched keys", async ({ request }) => {
    expect((await post(request, { ...valid, action: "force-merge" })).status()).toBe(400);
    expect((await post(request, { ...valid, action: "reject" })).status()).toBe(422);
    expect((await post(request, { ...valid, action: "changes", note: "  " })).status()).toBe(422);
    expect((await post(request, { ...valid, action: "reject", reason: "whatever" })).status()).toBe(400);
    expect((await post(request, valid, "another-key")).status()).toBe(400);
    expect((await post(request, { ...valid, action: "reject", reason: "tooRisky" })).status()).toBe(200);
  });

  test("refuses anything shaped like a Claude token, in any field", async ({ request }) => {
    const token = `sk-ant-oat01-${"a".repeat(40)}`;
    const inNote = await post(request, { ...valid, action: "changes", note: `use ${token}` });
    expect(inNote.status()).toBe(400);
    expect(await inNote.json()).toEqual({ error: "credential_not_allowed" });
    expect((await post(request, { ...valid, extra: { nested: [token] } })).status()).toBe(400);
  });

  test("sends basic security headers and is never indexed", async ({ request }) => {
    const response = await request.get("/deck");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response.headers()["x-frame-options"]).toBe("DENY");
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toMatch(/Disallow: \//);
  });
});
