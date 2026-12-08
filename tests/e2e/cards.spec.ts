import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { TOP_CARD, topCard } from "./helpers";
import { deliver, github } from "./support/github";
import { latestRun } from "./support/preview";
import { agentBuilds, agentTests, requestWorkspace } from "./support/requests";
import { acceptByApi, cookieHeader, inviteByApi, person, sessionFor, type Person } from "./support/session";

const as = (who: Person) => ({ headers: cookieHeader(who) });
const SERVER = readFileSync(path.join(__dirname, "../support/fixtures/tiny-app/server.js"), "utf8");
const changed = (heading: string) => ({ "server.js": SERVER.replace("Tiny app is running", heading) });

type GitHubPull = { number: number; head: string; draft: boolean; state: string; merged: boolean; mergedWith?: { method: string; title: string; message: string } };
type View = { id: string; status: string; title: string; branch: string; pull: { number: number } | null };

/** A request written, confirmed, built by the agent and sent to the CTO by its Requester: one card. */
async function sendCard(request: APIRequestContext, who: Person, slug: string, repoId: string, fullName: string, words: string, heading: string): Promise<View> {
  const created = await request.post(`/api/w/${slug}/requests`, { data: { repoId, text: words }, ...as(who) });
  expect(created.status()).toBe(200);
  const { id } = ((await created.json()) as { request: View }).request;
  const url = `/api/w/${slug}/requests/${id}`;
  expect((await request.post(url, { data: { action: "confirm" }, ...as(who) })).status()).toBe(200);
  await agentBuilds(request, fullName, changed(heading));
  await expect.poll(async () => ((await (await request.get(url, as(who))).json()) as { request: View }).request.status, { timeout: 30_000 }).toBe("ready_for_requester");
  const sent = await request.post(url, { data: { action: "send" }, ...as(who) });
  expect(sent.status()).toBe(200);
  return ((await sent.json()) as { request: View }).request;
}

const pullOf = async (fullName: string, number: number) => (await github<GitHubPull[]>("pulls", fullName)).find((pull) => pull.number === number)!;
/** The repository's own CI reports on the head of the pull request, and GitHub tells us. */
async function checks(request: APIRequestContext, fullName: string, number: number, conclusion: "success" | "failure") {
  const payload = await github("setChecks", fullName, number, { runs: [{ name: "test", conclusion }] });
  expect(await (await deliver(request, "check_suite", payload)).json()).toEqual({ result: "handled" });
}
const stage = (page: Page) => page.getByTestId("request-stage");

test.describe("the Validator's deck, with real cards (PROMPT_MVP §6.9)", () => {
  test.describe.configure({ timeout: 240_000 });

  test("a swipe to the right merges the pull request on GitHub, after the five seconds to undo", async ({ browser, request, baseURL }) => {
    const { admin, rita, slug, repoId, fullName, ritaPage } = await requestWorkspace(browser, request, baseURL!);
    const vera = person("vera");
    await acceptByApi(request, vera, await inviteByApi(request, admin, slug, vera.email, "validator"));
    const page = await sessionFor(browser, vera, baseURL!);

    // Nothing to review yet.
    await page.goto(`/w/${slug}/deck`);
    await expect(page.getByTestId("deck-empty")).toContainText("All caught up");
    await expect(page.getByTestId("reset-demo")).toHaveCount(0);

    // Rita sends a request: the card arrives on its own, no reload.
    const sent = await sendCard(request, rita, slug, repoId, fullName, "Our sales team needs an export button on the orders page.", "Tiny app has an export button");
    const number = sent.pull!.number;
    expect(await pullOf(fullName, number)).toMatchObject({ draft: false, state: "open" });
    const card = topCard(page);
    await expect(card).toHaveAttribute("data-card-id", `${sent.id}:0`, { timeout: 15_000 });
    await expect(card).toContainText(sent.title);
    await expect(card).toContainText("Rita");
    await expect(card).toContainText(fullName);
    // "What changes", written from the diff GitHub returned.
    await expect(card).toContainText("Adds server.js");
    await expect(card).toContainText("No checks");
    await expect(card).toContainText("Medium");
    await expect(card).toContainText("No QA");
    await expect(page.getByTestId("pending-count")).toHaveText("1");
    await expect(card.getByRole("link", { name: "View on GitHub" })).toHaveAttribute("href", new RegExp(`/pull/${number}$`));
    // Without a preview, the way in is the request itself.
    await expect(card.getByTestId("card-preview")).toHaveAttribute("href", `/w/${slug}/requests/${sent.id}`);
    await card.getByTestId("show-files").click();
    await expect(page.getByRole("dialog", { name: "Changed files" })).toContainText("server.js");
    await page.keyboard.press("Escape");

    // The repository's CI fails: the card says so and resists, in the interface and on the server.
    await checks(request, fullName, number, "failure");
    await expect(card).toContainText("Failing", { timeout: 15_000 });
    await page.getByTestId("action-merge").click();
    await expect(page.getByTestId("deck-blocked")).toContainText("This card can't be merged yet");
    const forced = await request.post(`/api/w/${slug}/cards/${sent.id}/decision`, { data: { id: "forced-merge-0001", action: "merge", round: 0 }, ...as(vera) });
    expect(await forced.json()).toEqual({ ok: true, outcome: "blocked", blockers: [{ kind: "checks_failing" }] });
    // The Requester cannot decide at all.
    expect((await request.post(`/api/w/${slug}/cards/${sent.id}/decision`, { data: { id: "forced-merge-0002", action: "merge", round: 0 }, ...as(rita) })).status()).toBe(403);
    expect((await pullOf(fullName, number)).merged).toBe(false);

    // Green again: merge, then change her mind within five seconds. Nothing reached GitHub.
    await checks(request, fullName, number, "success");
    await expect(card).toContainText("Passing", { timeout: 15_000 });
    await page.getByTestId("action-merge").click();
    await expect(page.getByTestId("deck-undo")).toContainText("Merging");
    await page.getByTestId("undo").click();
    await expect(topCard(page)).toHaveAttribute("data-card-id", `${sent.id}:0`);
    await page.waitForTimeout(6_000);
    expect((await pullOf(fullName, number)).merged).toBe(false);

    // For good this time.
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("deck-empty")).toBeVisible();
    await expect.poll(async () => (await pullOf(fullName, number)).merged, { timeout: 20_000 }).toBe(true);
    const merged = await pullOf(fullName, number);
    expect(merged.mergedWith).toEqual({ method: "squash", title: `${sent.title} (#${number})`, message: "Request #1 in BuildSwipe. Merged by Vera." });
    await expect(page.getByTestId("pending-count")).toHaveCount(0);
    await expect(page.getByTestId("deck-error")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("deck-empty")).toContainText("All caught up");

    // The Requester reads what happened, and has nothing left to press.
    await ritaPage.goto(`/w/${slug}/requests/${sent.id}`);
    await expect(stage(ritaPage)).toHaveAttribute("data-status", "merged");
    await expect(stage(ritaPage)).toContainText("Merged");
    await expect(ritaPage.getByTestId("request-decision")).toContainText("Merged by Vera.");
    await expect(ritaPage.getByTestId("send-request")).toHaveCount(0);
    await expect(ritaPage.getByTestId("ask-change")).toHaveCount(0);
  });

  test("a swipe to the left rejects with a reason; a swipe up sends the agent back with the Validator's words", async ({ browser, request, baseURL }) => {
    const { admin, rita, slug, repoId, fullName, ritaPage } = await requestWorkspace(browser, request, baseURL!);
    const vera = person("vera");
    await acceptByApi(request, vera, await inviteByApi(request, admin, slug, vera.email, "validator"));
    const first = await sendCard(request, rita, slug, repoId, fullName, "Our sales team needs an export button on the orders page.", "Tiny app has an export button");
    const second = await sendCard(request, rita, slug, repoId, fullName, "Finance wants a print button on every invoice.", "Tiny app has a print button");

    const page = await sessionFor(browser, vera, baseURL!);
    await page.goto(`/w/${slug}/deck`);
    await expect(page.getByTestId("deck-count")).toHaveText("2 cards waiting");
    await expect(topCard(page)).toHaveAttribute("data-card-id", `${first.id}:0`);
    // The number of waiting cards follows the Validator across the app, and the deck screen never scrolls.
    await expect(page.getByTestId("pending-count")).toHaveText("2");
    await page.getByTestId("nav-team").click();
    await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
    await expect(page.getByTestId("pending-count")).toHaveText("2");
    await page.getByTestId("nav-deck").click();
    // The deck is loaded again (its skeleton shows for a moment): wait for the real one.
    await expect(page.getByTestId("deck-skeleton")).toHaveCount(0);
    await expect(page.locator(`${TOP_CARD}:visible`)).toHaveAttribute("data-card-id", `${first.id}:0`);
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1)).toBe(false);

    // Reject: a reason is asked for, then the pull request is closed and the Requester reads why.
    await page.getByTestId("action-reject").click();
    const reject = page.getByRole("dialog", { name: "Why are you rejecting this?" });
    await reject.getByRole("radio", { name: "Wrong approach" }).click();
    await reject.getByLabel("Add a note").fill("Use the export service we already have.");
    await page.getByTestId("confirm-reject").click();
    await expect(topCard(page)).toHaveAttribute("data-card-id", `${second.id}:0`);
    await expect.poll(async () => (await pullOf(fullName, first.pull!.number)).state, { timeout: 20_000 }).toBe("closed");
    expect((await pullOf(fullName, first.pull!.number)).merged).toBe(false);
    await ritaPage.goto(`/w/${slug}/requests/${first.id}`);
    await expect(stage(ritaPage)).toHaveAttribute("data-status", "rejected");
    const decision = ritaPage.getByTestId("request-decision");
    await expect(decision).toContainText("Rejected by Vera.");
    await expect(decision.getByTestId("decision-reason")).toContainText("Wrong approach");
    await expect(decision.getByTestId("decision-note")).toContainText("Use the export service we already have.");

    // Request changes: the agent starts again in the repository's Actions, on Rita's secret.
    await ritaPage.goto(`/w/${slug}/requests/${second.id}`);
    await expect(stage(ritaPage)).toHaveAttribute("data-status", "awaiting_validator");
    await page.keyboard.press("ArrowUp");
    const changes = page.getByRole("dialog", { name: "What should change?" });
    await changes.getByLabel("Your feedback").fill("Put the button at the top of the invoice.");
    await page.getByTestId("confirm-changes").click();
    await expect(page.getByTestId("deck-empty")).toBeVisible();
    // Rita has the request open: it follows the CTO's decision without a reload.
    await expect(stage(ritaPage)).toHaveAttribute("data-status", "building", { timeout: 20_000 });
    await expect(ritaPage.getByTestId("request-feedback").locator('[data-kind="validator"]')).toContainText("From the CTO");
    await expect(ritaPage.getByTestId("request-feedback")).toContainText("Put the button at the top of the invoice.");
    expect((await latestRun(fullName)).inputs).toMatchObject({ mode: "build", claude_secret: "CLAUDE_TOKEN_RITA" });
    const again = await agentBuilds(request, fullName, changed("Tiny app has a print button at the top"));
    expect(again.context).toMatchObject({ startFrom: "branch", branch: second.branch });
    expect(again.context.task.changes.at(-1)).toEqual({ askedBy: "validator", text: "Put the button at the top of the invoice." });
    expect((await pullOf(fullName, second.pull!.number)).state).toBe("open");

    // Rita looks at the new work and sends it again: the same request comes back as a new card.
    await expect(stage(ritaPage)).toHaveAttribute("data-status", "ready_for_requester", { timeout: 30_000 });
    await ritaPage.getByTestId("send-request").click();
    await expect(stage(ritaPage)).toHaveAttribute("data-status", "awaiting_validator");
    await expect(topCard(page)).toHaveAttribute("data-card-id", `${second.id}:1`, { timeout: 15_000 });
    // A notification about that card opens the deck on it.
    await page.goto(`/w/${slug}/deck?card=${second.id}`);
    await expect(topCard(page)).toHaveAttribute("data-card-id", `${second.id}:1`);

    // Meanwhile someone merges it on GitHub itself: the card leaves, and the request says where it was merged.
    const merged = await github<{ repositoryId: number; number: number }>("mergePull", fullName, second.pull!.number);
    await deliver(request, "pull_request", { action: "closed", number: merged.number, pull_request: { number: merged.number, merged: true }, repository: { id: merged.repositoryId } });
    await expect(page.getByTestId("deck-empty")).toBeVisible({ timeout: 15_000 });
    await ritaPage.reload();
    await expect(ritaPage.getByTestId("request-decision")).toContainText("Merged on GitHub.");
  });

  test("a failed filmed test: the card shows it, plays it, and cannot be merged by swipe", async ({ browser, request, baseURL }) => {
    const { admin, rita, slug, repoId, fullName } = await requestWorkspace(browser, request, baseURL!, { preview: true });
    const created = await request.post(`/api/w/${slug}/requests`, { data: { repoId, text: "Our sales team needs an export button on the orders page." }, ...as(rita) });
    const { id } = ((await created.json()) as { request: View }).request;
    const url = `/api/w/${slug}/requests/${id}`;
    await request.post(url, { data: { action: "confirm" }, ...as(rita) });
    await agentBuilds(request, fullName, changed("Tiny app has an export button"));
    const status = async () => ((await (await request.get(url, as(rita))).json()) as { request: View }).request.status;
    await expect.poll(status, { timeout: 60_000 }).toBe("qa_running");
    await agentTests(request, fullName, [{ result: "passed" }, { result: "failed", reason: "The page shows an error after it loads." }]);
    await expect.poll(status, { timeout: 30_000 }).toBe("ready_for_requester");
    // The Requester may send it to the CTO all the same.
    const sent = ((await (await request.post(url, { data: { action: "send" }, ...as(rita) })).json()) as { request: View }).request;
    const number = sent.pull!.number;
    await checks(request, fullName, number, "success");

    // The Admin reviews too.
    const page = await sessionFor(browser, admin, baseURL!);
    await page.goto(`/w/${slug}/deck`);
    const card = topCard(page);
    await expect(card).toHaveAttribute("data-card-id", `${id}:0`);
    await expect(card.getByTestId("open-qa")).toContainText("1/2");
    await expect(card).toContainText("High");
    await expect(card).toContainText("QA failed");
    await expect(card).toContainText("Passing");
    await expect(card.getByTestId("card-preview")).toHaveAttribute("href", new RegExp(`^/w/${slug}/previews/[0-9a-f-]{36}$`));

    // The recordings open from the card: failures first, from our storage.
    await card.getByTestId("open-qa").click();
    await expect(page.getByTestId("qa-player")).toBeVisible();
    await expect(page.getByTestId("qa-tab").nth(0)).toHaveAttribute("data-result", "failed");
    await expect(page.getByTestId("qa-reason")).toContainText("The page shows an error after it loads.");
    await expect(page.getByTestId("qa-video")).toHaveAttribute("src", /\/files\/qa\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/1\.mp4\?/);
    await page.getByTestId("qa-close").click();

    // Merge is refused every way: key, button, and straight at the server.
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("deck-blocked")).toContainText("1 QA test failed.");
    await page.getByTestId("action-merge").click();
    await expect(topCard(page)).toHaveAttribute("data-card-id", `${id}:0`);
    const forced = await request.post(`/api/w/${slug}/cards/${id}/decision`, { data: { id: "forced-merge-0003", action: "merge", round: 0 }, ...as(admin) });
    expect(await forced.json()).toEqual({ ok: true, outcome: "blocked", blockers: [{ kind: "qa_failed", count: 1 }] });
    await page.waitForTimeout(6_000);
    expect(await pullOf(fullName, number)).toMatchObject({ state: "open", merged: false });

    // It can still be rejected; the request's sandbox is destroyed with it.
    await page.getByTestId("action-reject").click();
    await page.getByRole("dialog", { name: "Why are you rejecting this?" }).getByRole("radio", { name: "Too risky" }).click();
    await page.getByTestId("confirm-reject").click();
    await expect.poll(async () => (await pullOf(fullName, number)).state, { timeout: 20_000 }).toBe("closed");
    const after = ((await (await request.get(url, as(admin))).json()) as { request: { status: string; preview: { status: string } | null } }).request;
    expect(after).toMatchObject({ status: "rejected", preview: { status: "stopped" } });
  });
});
