import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { topCard } from "./helpers";
import { github } from "./support/github";
import { agentBuilds, requestWorkspace } from "./support/requests";
import { acceptByApi, cookieHeader, createWorkspaceByApi, inviteByApi, person, sessionFor, type Person } from "./support/session";

const as = (who: Person) => ({ headers: cookieHeader(who) });
const SERVER = readFileSync(path.join(__dirname, "../support/fixtures/tiny-app/server.js"), "utf8");

type GitHubPull = { number: number; merged: boolean; mergedWith?: { method: string } };
type View = { id: string; number: number; status: string; title: string; pull: { number: number } | null };

/** A request written and confirmed by its Requester, then built by the agent with these files. */
async function build(request: APIRequestContext, who: Person, slug: string, repoId: string, fullName: string, words: string, files: Record<string, string>): Promise<View> {
  const created = await request.post(`/api/w/${slug}/requests`, { data: { repoId, text: words }, ...as(who) });
  expect(created.status()).toBe(200);
  const { id } = ((await created.json()) as { request: View }).request;
  const url = `/api/w/${slug}/requests/${id}`;
  expect((await request.post(url, { data: { action: "confirm" }, ...as(who) })).status()).toBe(200);
  await agentBuilds(request, fullName, files);
  await expect.poll(async () => ((await (await request.get(url, as(who))).json()) as { request: View }).request.status, { timeout: 30_000 }).not.toBe("building");
  return ((await (await request.get(url, as(who))).json()) as { request: View }).request;
}

test.describe("step 8: a repository's rules, the audit log, demo data (PROMPT_MVP §6.10, §6.12, §6.13)", () => {
  test.describe.configure({ timeout: 240_000 });

  test("an Admin sets the rules of a repository; they are applied, and the audit log tells the story", async ({ browser, request, baseURL }) => {
    const { admin, rita, slug, repoId, fullName, adminPage, ritaPage } = await requestWorkspace(browser, request, baseURL!);
    const vera = person("vera");
    await acceptByApi(request, vera, await inviteByApi(request, admin, slug, vera.email, "validator"));
    // A folder the defaults do not cover, for the suggestions.
    await github("actionsPush", fullName, "main", { "app/checkout/pay.js": "// pay" }, "main");

    // From the repository's page to its rules: the defaults are there.
    await adminPage.getByTestId("open-rules").click();
    await expect(adminPage).toHaveURL(new RegExp(`/repos/${repoId}/rules$`));
    await expect(adminPage.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible();
    const patterns = adminPage.getByTestId("rules-patterns");
    await expect(patterns).toHaveValue(/\.github\/\*\*\n\.env\n/);
    await expect(adminPage.getByTestId("rules-lines")).toHaveValue("2000");
    await expect(adminPage.getByTestId("rules-method")).toHaveValue("squash");
    await expect(adminPage.getByTestId("rules-everyone")).toBeChecked();
    await expect(adminPage.getByTestId("rules-qa")).toBeChecked();

    // A folder found in the repository is offered, and added with one tap.
    await expect(adminPage.getByTestId("rules-detected")).toContainText("app/checkout/**");
    await adminPage.getByTestId("rules-add-detected").click();
    await expect(patterns).toHaveValue(/\napp\/checkout\/\*\*$/);
    await expect(adminPage.getByTestId("rules-detected")).toHaveCount(0);

    // A pattern that cannot be read is said so, and nothing is saved.
    const good = await patterns.inputValue();
    await patterns.fill(`${good}\n/etc/passwd`);
    await adminPage.getByTestId("rules-save").click();
    await expect(adminPage.getByTestId("rules-error")).toContainText("/etc/passwd");
    await patterns.fill(good);

    // Rebase, sixty lines at most, and only Vera decides.
    await adminPage.getByTestId("rules-method").selectOption("rebase");
    await adminPage.getByTestId("rules-lines").fill("60");
    await adminPage.getByTestId("rules-chosen").check();
    await adminPage.getByTestId("rules-save").click();
    await expect(adminPage.getByTestId("rules-error")).toContainText("Pick at least one person.");
    await adminPage.locator(`[data-testid="rules-reviewer"][data-email="${vera.email}"]`).check();
    await adminPage.getByTestId("rules-qa-notes").fill("Sign in as demo@example.com.");
    await adminPage.getByTestId("rules-save").click();
    await expect(adminPage.getByTestId("rules-saved")).toBeVisible();

    // Still there after a reload: it was the server that saved them.
    await adminPage.reload();
    await expect(adminPage.getByTestId("rules-method")).toHaveValue("rebase");
    await expect(adminPage.getByTestId("rules-lines")).toHaveValue("60");
    await expect(adminPage.getByTestId("rules-chosen")).toBeChecked();
    await expect(adminPage.locator(`[data-testid="rules-reviewer"][data-email="${vera.email}"]`)).toBeChecked();
    await expect(adminPage.locator(`[data-testid="rules-reviewer"][data-email="${admin.email}"]`)).not.toBeChecked();
    await expect(adminPage.getByTestId("rules-patterns")).toHaveValue(/app\/checkout\/\*\*/);
    await expect(adminPage.getByTestId("rules-qa-notes")).toHaveValue("Sign in as demo@example.com.");
    // The page fits a phone: nothing scrolls sideways.
    expect(await adminPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Too large for the rule: nothing is published, and the Requester is told why.
    const big = await build(request, rita, slug, repoId, fullName, "Add a long page of release notes to the app.", { "notes/release.txt": Array.from({ length: 80 }, (_, index) => `note ${index}`).join("\n") });
    expect(big.status).toBe("failed");
    await ritaPage.goto(`/w/${slug}/requests/${big.id}`);
    await expect(ritaPage.getByTestId("request-failure")).toHaveAttribute("data-failure", "tooLarge");
    await expect(ritaPage.getByTestId("request-failure")).toContainText("larger than this repository allows");
    // The path the Admin added is protected now.
    const guarded = await build(request, rita, slug, repoId, fullName, "Change the payment page of the checkout.", { "app/checkout/pay.js": "// changed" });
    expect(guarded.status).toBe("failed");
    await ritaPage.goto(`/w/${slug}/requests/${guarded.id}`);
    await expect(ritaPage.getByTestId("request-failure")).toHaveAttribute("data-failure", "protectedPaths");
    await expect(ritaPage.getByTestId("failure-files")).toContainText("app/checkout/pay.js");

    // A small change goes through, and reaches the deck of the one Validator on the list.
    const small = await build(request, rita, slug, repoId, fullName, "Our sales team needs an export button on the orders page.", { "server.js": SERVER.replace("Tiny app is running", "Tiny app has an export button") });
    expect(small.status).toBe("ready_for_requester");
    expect((await request.post(`/api/w/${slug}/requests/${small.id}`, { data: { action: "send" }, ...as(rita) })).status()).toBe(200);
    await adminPage.goto(`/w/${slug}/deck`);
    await expect(adminPage.getByTestId("deck-empty")).toBeVisible();
    expect((await request.post(`/api/w/${slug}/cards/${small.id}/decision`, { data: { id: "admin-merge-0001", action: "merge", round: 0 }, ...as(admin) })).status()).toBe(403);

    const veraPage = await sessionFor(browser, vera, baseURL!);
    await veraPage.goto(`/w/${slug}/deck`);
    await expect(topCard(veraPage)).toHaveAttribute("data-card-id", `${small.id}:0`);
    await veraPage.keyboard.press("ArrowRight");
    await expect(veraPage.getByTestId("deck-empty")).toBeVisible();
    const pulls = () => github<GitHubPull[]>("pulls", fullName);
    await expect.poll(async () => (await pulls()).find((pull) => pull.number === small.pull?.number)?.merged, { timeout: 20_000 }).toBe(true);
    // Merged the way the rules say.
    expect((await pulls()).find((pull) => pull.number === small.pull?.number)?.mergedWith).toMatchObject({ method: "rebase" });

    // The audit log, from Settings: who requested, confirmed, merged, and when.
    await veraPage.getByTestId("nav-settings").click();
    await veraPage.getByTestId("open-audit").click();
    await expect(veraPage.getByRole("heading", { level: 1, name: "Audit log" })).toBeVisible();
    const log = veraPage.getByTestId("audit-log");
    const merged = log.locator('[data-action="request.merged"]');
    await expect(merged).toContainText(`Request #${small.number}`);
    await expect(merged).toContainText("Method: rebase");
    await expect(merged.getByTestId("audit-actor")).toHaveText("Vera");
    await expect(merged.locator("time")).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
    await expect(log.locator('[data-action="request.created"]').first()).toContainText("Rita");
    await expect(log.locator('[data-action="request.confirmed"]').first()).toContainText("Rita");
    await expect(log.locator('[data-action="request.sent"]')).toContainText(`Request #${small.number}`);
    await expect(log.locator('[data-action="repo.settingsChanged"]')).toContainText("Changed: protectedPaths, maxDiffLines, mergeMethod, qaNotes, validatorIds");
    // Nothing on the page edits or deletes a line.
    await expect(log.getByRole("button")).toHaveCount(0);
    await expect(log.getByRole("textbox")).toHaveCount(0);
    // Older lines come on demand, without losing one.
    const shown = await veraPage.getByTestId("audit-entry").count();
    if ((await veraPage.getByTestId("audit-more").count()) > 0) {
      await veraPage.getByTestId("audit-more").click();
      await expect.poll(() => veraPage.getByTestId("audit-entry").count()).toBeGreaterThan(shown);
    }
    await expect(veraPage.locator('[data-action="workspace.created"]')).toHaveCount(1);

    // The export is a real file, with the same story.
    const [download] = await Promise.all([veraPage.waitForEvent("download"), veraPage.getByTestId("audit-export").click()]);
    expect(download.suggestedFilename()).toBe(`buildswipe-audit-${slug}.csv`);
    const file = readFileSync(await download.path(), "utf8");
    expect(file).toContain("\"when_utc\",\"who\",\"email\",\"action\",\"request\",\"details\"");
    expect(file).toContain(`"Vera","${vera.email}","Merged","#${small.number}"`);
    expect(file).toContain(`"Rita","${rita.email}","Requested","#${small.number}"`);

    // A Requester has no audit log, by its address either.
    await ritaPage.goto(`/w/${slug}/settings`);
    await expect(ritaPage.getByTestId("open-audit")).toHaveCount(0);
    await expect(ritaPage.getByTestId("demo-data")).toHaveCount(0);
    await ritaPage.goto(`/w/${slug}/audit`);
    await expect(ritaPage.getByTestId("not-found")).toBeVisible();
    await ritaPage.goto(`/w/${slug}/repos/${repoId}/rules`);
    await expect(ritaPage.getByTestId("not-found")).toBeVisible();
  });

  test("Load demo data fills the deck with sample cards and real recordings, without a repository", async ({ browser, request, baseURL }) => {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, "Showroom");
    const vera = person("vera");
    await acceptByApi(request, vera, await inviteByApi(request, admin, slug, vera.email, "validator"));
    const page = await sessionFor(browser, admin, baseURL!);
    const veraPage = await sessionFor(browser, vera, baseURL!);

    // A Validator's deck is empty, and they have no button to change that.
    await veraPage.goto(`/w/${slug}/deck`);
    await expect(veraPage.getByTestId("deck-empty")).toBeVisible();

    await page.goto(`/w/${slug}/settings`);
    await expect(page.getByTestId("demo-data")).toHaveAttribute("data-on", "false");
    await page.getByTestId("demo-load").click();
    await expect(page.getByTestId("demo-data")).toHaveAttribute("data-on", "true");

    // The cards arrive in the Validator's deck on their own, marked as samples.
    await expect(veraPage.getByTestId("deck-count")).toHaveText("5 cards waiting", { timeout: 15_000 });
    await expect(topCard(veraPage)).toContainText("Export the customer list as CSV");
    await expect(topCard(veraPage).getByTestId("card-sample")).toHaveText("Sample");
    await expect(veraPage.getByTestId("pending-count")).toHaveText("5");

    // A real recording plays from the card.
    await topCard(veraPage).getByTestId("open-qa").click();
    await expect(veraPage.getByTestId("qa-player")).toBeVisible();
    const video = veraPage.getByTestId("qa-player").locator("video").first();
    await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.readyState >= 1 && node.duration > 1), { timeout: 15_000 }).toBe(true);
    await veraPage.getByTestId("qa-close").click();

    // Merging a sample is a decision like another on screen, and reaches no repository.
    const sent: string[] = [];
    veraPage.on("request", (call) => {
      if (call.method() === "POST") sent.push(new URL(call.url()).pathname);
    });
    await veraPage.keyboard.press("ArrowRight");
    await expect(veraPage.getByTestId("deck-undo")).toContainText("Merging");
    await expect(topCard(veraPage)).toContainText("Add a Last contacted column to leads");
    await expect(veraPage.getByTestId("pending-count")).toHaveText("4");
    // After the five seconds to undo, it is sent to the sample endpoint only.
    await expect.poll(() => sent, { timeout: 15_000 }).toContain("/api/demo/decisions");
    expect(sent.some((pathname) => pathname.includes("/cards/"))).toBe(false);
    await expect(veraPage.getByTestId("deck-count")).toHaveText("4 cards waiting");
    // It stays decided on this device.
    await veraPage.reload();
    await expect(veraPage.getByTestId("deck-count")).toHaveText("4 cards waiting");

    // The Admin sees them too; the log says who loaded them.
    await page.getByTestId("nav-deck").click();
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");
    await page.goto(`/w/${slug}/audit`);
    await expect(page.locator('[data-action="demo.loaded"]')).toContainText("Loaded demo data");

    // Removed for everyone, at once.
    await page.goto(`/w/${slug}/settings`);
    await page.getByTestId("demo-remove").click();
    await expect(page.getByTestId("demo-data")).toHaveAttribute("data-on", "false");
    await expect(veraPage.getByTestId("deck-empty")).toBeVisible({ timeout: 15_000 });
    await expect(veraPage.getByTestId("pending-count")).toHaveCount(0);
  });
});
