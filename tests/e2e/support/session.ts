import { randomBytes } from "node:crypto";
import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { signTestSession, TEST_SESSION_COOKIE } from "../../../src/server/auth/test-session";

/**
 * Test sign-in: a cookie signed with the run's secret, which the app only
 * accepts when it is started for these tests (never when hosted).
 */
export type Person = { handle: string; email: string; name: string; cookie: string };

export function person(label: string): Person {
  // Unique per test, so tests running side by side never share data.
  const handle = `${label}-${randomBytes(4).toString("hex")}`;
  const email = `${handle}@example.com`;
  const secret = process.env.E2E_AUTH_SECRET;
  if (!secret) throw new Error("E2E_AUTH_SECRET is not set (see playwright.config.ts).");
  const name = label.charAt(0).toUpperCase() + label.slice(1);
  return { handle, email, name, cookie: signTestSession({ authId: `e2e_${handle}`, email, name }, secret) };
}

export async function signIn(context: BrowserContext, who: Person, baseURL: string): Promise<void> {
  await context.addCookies([{ name: TEST_SESSION_COOKIE, value: who.cookie, url: baseURL }]);
}

/** A separate browser for a second person. */
export async function sessionFor(browser: Browser, who: Person, baseURL: string): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  await signIn(context, who, baseURL);
  return context.newPage();
}

export const cookieHeader = (who: Person) => ({ cookie: `${TEST_SESSION_COOKIE}=${who.cookie}` });

/** Creates a workspace through the interface and returns its address. */
export async function createWorkspace(page: Page, name: string): Promise<string> {
  await page.goto("/welcome");
  await page.getByTestId("workspace-name-input").fill(name);
  await page.getByTestId("create-workspace").click();
  await expect(page).toHaveURL(/\/w\/[a-z0-9-]+\/settings$/);
  return new URL(page.url()).pathname.split("/")[2]!;
}

/** Creates a workspace through the API (faster, for tests about something else). */
export async function createWorkspaceByApi(request: APIRequestContext, who: Person, name: string): Promise<string> {
  const response = await request.post("/api/orgs", { data: { name }, headers: cookieHeader(who) });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { slug: string }).slug;
}

export async function inviteByApi(
  request: APIRequestContext,
  admin: Person,
  slug: string,
  email: string,
  role: "admin" | "validator" | "requester",
): Promise<string> {
  const response = await request.post(`/api/w/${slug}/invitations`, {
    data: { email, role },
    headers: cookieHeader(admin),
  });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { id: string }).id;
}

export async function acceptByApi(request: APIRequestContext, who: Person, invitationId: string): Promise<void> {
  const response = await request.post(`/api/invitations/${invitationId}/accept`, { headers: cookieHeader(who) });
  expect(response.status()).toBe(200);
}
