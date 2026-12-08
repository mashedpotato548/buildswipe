import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser } from "@playwright/test";
import { freePort, tinyConfig } from "../support/local-sandbox";
import { github, githubAccount, installWorkflows } from "./support/github";
import { addSandboxRepo, connectClaude, latestRun } from "./support/preview";
import { agentBuilds, agentTests, AGENT_REPORT } from "./support/requests";
import { acceptByApi, cookieHeader, createWorkspaceByApi, inviteByApi, person, sessionFor, type Person } from "./support/session";

const as = (who: Person) => ({ headers: cookieHeader(who) });
const SERVER = readFileSync(path.join(__dirname, "../support/fixtures/tiny-app/server.js"), "utf8");
const changed = (heading: string) => ({ "server.js": SERVER.replace("Tiny app is running", heading) });
const WORDS = "Our sales team needs a button on the orders page to export the list as a spreadsheet.";
/** A real, tiny PNG (four grey pixels), so that the browser can show it. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGNoAAMGCAUAKg4GARWeQtcAAAAASUVORK5CYII=", "base64");

/**
 * A workspace ready for requests: a repository connected with its workflow
 * files merged, and a Requester whose Claude secret has been tested. With
 * `preview`, the repository also has a reviewed preview configuration.
 */
async function workspace(browser: Browser, request: APIRequestContext, baseURL: string, options: { preview?: boolean } = {}) {
  const admin = person("cto");
  const rita = person("rita");
  const slug = await createWorkspaceByApi(request, admin, "Acme");
  await githubAccount(admin, [{ name: "shop" }]);
  const fullName = `${admin.handle}/shop`;
  addSandboxRepo(fullName);

  const adminPage = await sessionFor(browser, admin, baseURL);
  await adminPage.context().addCookies([{ name: "gh_user", value: admin.handle, url: process.env.E2E_GITHUB_URL! }]);
  await adminPage.goto(`/w/${slug}/repos`);
  await adminPage.getByTestId("connect-github").click();
  await adminPage.getByTestId("repo-choice").filter({ hasText: fullName }).getByTestId("repo-connect").click();
  await expect(adminPage).toHaveURL(/\/repos\/[0-9a-f-]{36}$/);
  const repoId = new URL(adminPage.url()).pathname.split("/").at(-1)!;
  await installWorkflows(request, admin, slug, repoId, fullName);

  await acceptByApi(request, rita, await inviteByApi(request, admin, slug, rita.email, "requester"));
  await connectClaude(request, rita, slug, repoId, fullName, "CLAUDE_TOKEN_RITA");

  if (options.preview) {
    const base = `/api/w/${slug}/repos/${repoId}/preview`;
    expect((await request.put(base, { data: { config: tinyConfig(await freePort()) }, ...as(admin) })).status()).toBe(200);
    expect((await request.put(`${base}/values`, { data: { name: "API_TOKEN", value: "pk_test_e2e_4242424242" }, ...as(admin) })).status()).toBe(200);
  }
  return { admin, rita, slug, fullName, repoId, adminPage, ritaPage: await sessionFor(browser, rita, baseURL) };
}

const stage = (page: import("@playwright/test").Page) => page.getByTestId("request-stage");

test.describe("a request, from the Requester's words to the CTO (PROMPT_MVP §4, §6.4 to §6.7)", () => {
  test.describe.configure({ timeout: 240_000 });

  test("the Requester describes, confirms the sheet, watches the filmed tests, asks for a fix and a change, and sends it to the CTO", async ({ browser, request, baseURL }) => {
    const { admin, slug, fullName, adminPage, ritaPage: page } = await workspace(browser, request, baseURL!, { preview: true });

    // Nothing yet; one action: a new request.
    await page.goto(`/w/${slug}/requests`);
    await expect(page.getByTestId("requests-empty")).toContainText("No requests yet");
    await page.getByTestId("new-request").click();
    await expect(page).toHaveURL(/\/requests\/new$/);
    await expect(page.getByTestId("request-repo")).toHaveValue(/[0-9a-f-]{36}/);
    await expect(page.getByTestId("repo-not-ready")).toHaveCount(0);
    await expect(page.getByTestId("write-sheet")).toBeDisabled();
    await page.getByTestId("request-text").fill(WORDS);
    await page.getByTestId("write-sheet").click();

    // The sheet, written by the AI, is theirs to correct before anything starts.
    await expect(page).toHaveURL(/\/requests\/[0-9a-f-]{36}$/);
    await expect(stage(page)).toHaveAttribute("data-status", "spec_ready");
    await expect(stage(page)).toContainText("Preparing");
    await expect(page.getByTestId("sheet-form")).toHaveAttribute("data-source", "ai");
    await expect(page.getByTestId("sheet-title")).toHaveValue(/^Add Our sales team needs a button/);
    await expect(page.getByTestId("request-words")).toHaveText(WORDS);
    await page.getByTestId("sheet-title").fill("Export the orders as a spreadsheet");
    await page.getByTestId("sheet-criteria").fill("On the home page, a visitor reads that there is an export button.\nThe page still loads.");
    await page.getByTestId("save-sheet").click();
    await expect(page.getByText("Saved")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("sheet-title")).toHaveValue("Export the orders as a spreadsheet");

    // Confirmed: the agent starts in the repository's Actions, on Rita's own Claude secret.
    await page.getByTestId("confirm-request").click();
    await expect(stage(page)).toHaveAttribute("data-status", "building");
    await expect(stage(page)).toContainText("Building");
    await expect(page.getByTestId("progress-building")).toHaveAttribute("data-state", "running");
    await expect(page.getByTestId("progress-preview")).toHaveAttribute("data-state", "waiting");
    await expect(page.getByTestId("sheet-form")).toHaveCount(0);
    await expect(page.getByTestId("sheet-view")).toContainText("a visitor reads that there is an export button");
    const run = await latestRun(fullName);
    expect(run.inputs).toMatchObject({ mode: "build", claude_secret: "CLAUDE_TOKEN_RITA" });

    // In GitHub Actions: the agent works, the branch is published, the preview starts.
    const task = await agentBuilds(request, fullName, changed("Tiny app has an export button"));
    expect(task.context).toMatchObject({ startFrom: "default", task: { request: { title: "Export the orders as a spreadsheet" }, changes: [] } });
    expect(task.context.branch).toBe("buildswipe/req-1-export-the-orders-as-a-spreadsheet");

    // The preview is healthy: the acceptance criteria are tested in a browser, in the repository's Actions, on Rita's secret.
    await expect(stage(page)).toHaveAttribute("data-status", "qa_running", { timeout: 30_000 });
    await expect(stage(page)).toContainText("Testing");
    await expect(page.getByTestId("progress-preview")).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("progress-testing")).toHaveAttribute("data-state", "running");
    expect((await latestRun(fullName)).inputs).toMatchObject({ claude_secret: "CLAUDE_TOKEN_RITA", credential_mode: "subscription" });
    const tested = await agentTests(request, fullName, [{ result: "passed" }, { result: "failed", reason: "The page shows an error after it loads." }]);
    expect(tested.context).toMatchObject({ title: "Export the orders as a spreadsheet", criteria: ["On the home page, a visitor reads that there is an export button.", "The page still loads."], minutes: 19 });

    // Ready to review, with words a non-developer can read, and one verdict per criterion.
    await expect(stage(page)).toHaveAttribute("data-status", "ready_for_requester", { timeout: 30_000 });
    await expect(stage(page)).toContainText("Ready to review");
    await expect(page.getByTestId("request-summary")).toHaveText(AGENT_REPORT.summary);
    await expect(page.getByTestId("request-qa")).toHaveAttribute("data-status", "done");
    await expect(page.getByTestId("qa-score")).toHaveAttribute("data-passed", "1");
    await expect(page.getByTestId("qa-score")).toContainText("1 of 2 passed");
    const results = page.getByTestId("qa-result");
    await expect(results).toHaveCount(2);
    await expect(results.nth(0)).toHaveAttribute("data-result", "passed");
    await expect(results.nth(1)).toHaveAttribute("data-result", "failed");
    await expect(results.nth(1)).toContainText("The page shows an error after it loads.");
    // The technical side is for the people who review.
    await expect(page.getByTestId("request-technical")).toHaveCount(0);
    await expect(page.getByTestId("request-logs")).toHaveCount(0);

    // "Watch the tests": the player, failures first, playing the recording kept in our storage.
    await page.getByTestId("watch-qa").click();
    await expect(page.getByTestId("qa-player")).toBeVisible();
    const tabs = page.getByTestId("qa-tab");
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toHaveAttribute("data-result", "failed");
    await expect(page.getByTestId("qa-criterion")).toHaveText("The page still loads.");
    await expect(page.getByTestId("qa-reason")).toContainText("The page shows an error after it loads.");
    await expect(page.getByTestId("qa-video")).toHaveAttribute("src", /\/files\/qa\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/1\.mp4\?/);
    await expect.poll(() => page.getByTestId("qa-video").evaluate((video) => (video as HTMLVideoElement).currentTime), { timeout: 15_000 }).toBeGreaterThan(0.3);
    await expect(page.getByTestId("qa-step")).toHaveCount(2);
    await page.getByTestId("qa-close").click();
    await expect(page.getByTestId("qa-player")).toBeHidden();

    // "Open preview": the agent's branch, running, behind the gate.
    const [preview] = await Promise.all([page.context().waitForEvent("page"), page.getByTestId("open-request-preview").click()]);
    await expect(preview.getByRole("heading", { name: "Tiny app has an export button" })).toBeVisible({ timeout: 30_000 });
    await preview.close();

    // A test failed: the one thing to do is "Request a fix". The agent goes back to the same branch with the report.
    await expect(page.getByTestId("ask-fix")).toBeVisible();
    await page.getByTestId("ask-fix").click();
    await expect(stage(page)).toHaveAttribute("data-status", "building");
    await expect(page.getByTestId("request-feedback").locator('[data-kind="qa"]')).toContainText("From the tests");
    await expect(page.getByTestId("request-feedback")).toContainText('Criterion 2 (failed): "The page still loads". What the tester saw: The page shows an error after it loads.');
    const fixed = await agentBuilds(request, fullName, changed("Tiny app has a working export button"));
    expect(fixed.context).toMatchObject({ startFrom: "branch", branch: task.context.branch });
    expect(fixed.context.task.changes).toHaveLength(1);
    expect(fixed.context.task.changes[0]).toMatchObject({ askedBy: "qa" });
    expect(fixed.context.task.changes[0]!.text).toContain("The page shows an error after it loads.");
    // The new commit is tested again, and this time everything passes.
    await expect(stage(page)).toHaveAttribute("data-status", "qa_running", { timeout: 30_000 });
    await agentTests(request, fullName, [{ result: "passed" }, { result: "passed" }]);
    await expect(stage(page)).toHaveAttribute("data-status", "ready_for_requester", { timeout: 30_000 });
    await expect(page.getByTestId("qa-score")).toHaveAttribute("data-passed", "2");
    await expect(page.getByTestId("ask-fix")).toHaveCount(0);

    // "Request a change": the agent goes back to the same branch with Rita's words.
    await page.getByTestId("ask-change").click();
    await page.getByTestId("change-text").fill("Say that the button is blue.");
    await page.getByTestId("send-change").click();
    await expect(stage(page)).toHaveAttribute("data-status", "building");
    await expect(page.getByTestId("request-feedback")).toContainText("Say that the button is blue.");
    const second = await agentBuilds(request, fullName, changed("Tiny app has a blue export button"));
    expect(second.context).toMatchObject({ startFrom: "branch", branch: task.context.branch });
    expect(second.context.task.changes.at(-1)).toEqual({ askedBy: "requester", text: "Say that the button is blue." });

    // This time the test run dies on the runner: the request is ready all the same, says the tests did not run, and offers to run them again.
    await expect(stage(page)).toHaveAttribute("data-status", "qa_running", { timeout: 30_000 });
    await agentTests(request, fullName, [], { failAt: "Install the browser" });
    await expect(stage(page)).toHaveAttribute("data-status", "ready_for_requester", { timeout: 30_000 });
    await expect(page.getByTestId("request-qa")).toHaveAttribute("data-status", "failed");
    await expect(page.getByTestId("qa-not-run")).toContainText("The tests could not run.");
    await expect(page.getByTestId("watch-qa")).toHaveCount(0);
    await expect(page.getByTestId("ask-fix")).toHaveCount(0);
    await page.getByTestId("rerun-qa").click();
    await expect(stage(page)).toHaveAttribute("data-status", "qa_running");
    await agentTests(request, fullName, [{ result: "passed" }, { result: "blocked", reason: "The sign-in page asks for a code sent by e-mail.", filmed: false }]);
    await expect(stage(page)).toHaveAttribute("data-status", "ready_for_requester", { timeout: 30_000 });
    await expect(page.getByTestId("qa-result").nth(1)).toHaveAttribute("data-result", "blocked");
    const [again] = await Promise.all([page.context().waitForEvent("page"), page.getByTestId("open-request-preview").click()]);
    await expect(again.getByRole("heading", { name: "Tiny app has a blue export button" })).toBeVisible({ timeout: 30_000 });
    await again.close();

    // On GitHub: one draft pull request with the fixed template, never merged by us.
    const pulls = await github<{ head: string; draft: boolean; state: string; merged: boolean; body: string }[]>("pulls", fullName);
    const opened = pulls.filter((pull) => pull.head === task.context.branch);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({ draft: true, state: "open", merged: false });
    expect(opened[0]!.body).toContain("## Summary (non-technical)");

    // "Send to CTO".
    await page.getByTestId("send-request").click();
    await expect(stage(page)).toHaveAttribute("data-status", "awaiting_validator");
    await expect(stage(page)).toContainText("With the CTO");
    await expect(page.getByTestId("request-sent")).toBeVisible();
    await expect(page.getByTestId("send-request")).toHaveCount(0);
    await expect(page.getByTestId("ask-change")).toHaveCount(0);

    // The Admin sees every request, who asked, the pull request and the preview's logs, and cannot be the one who "sends".
    await adminPage.goto(`/w/${slug}/requests`);
    const row = adminPage.getByTestId("request-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Export the orders as a spreadsheet");
    await expect(row).toContainText("by Rita");
    await expect(row).toHaveAttribute("data-stage", "withValidator");
    await row.click();
    await expect(adminPage.getByTestId("request-pull")).toHaveAttribute("href", /\/pull\/\d+$/);
    await expect(adminPage.getByTestId("request-technical")).toContainText(AGENT_REPORT.technicalDetails);
    await expect(adminPage.getByTestId("request-logs").getByTestId("step-health")).toHaveAttribute("data-state", "done");
    // The reviewers see the same verdicts and recordings.
    await expect(adminPage.getByTestId("qa-score")).toContainText("1 of 2 passed");
    await adminPage.getByTestId("watch-qa").click();
    // A test that could not run has nothing to show; the one that passed has its recording.
    await expect(adminPage.getByTestId("qa-tab").nth(0)).toHaveAttribute("data-result", "blocked");
    await expect(adminPage.getByTestId("qa-no-video")).toBeVisible();
    await adminPage.getByTestId("qa-tab").nth(1).click();
    await expect(adminPage.getByTestId("qa-video")).toHaveAttribute("src", /\/0\.mp4\?/);
    await adminPage.getByTestId("qa-close").click();
    await expect(adminPage.getByTestId("ask-fix")).toHaveCount(0);
    await expect(adminPage.getByTestId("send-request")).toHaveCount(0);
    expect(admin.handle).toBeTruthy();
  });

  test("questions sharpen the sheet; a change to protected files is refused and explained; a failed run can be tried again", async ({ browser, request, baseURL }) => {
    const { slug, fullName, ritaPage: page } = await workspace(browser, request, baseURL!);

    await page.goto(`/w/${slug}/requests/new`);
    await page.getByTestId("request-text").fill("Something vague about exporting orders.");
    await page.getByTestId("write-sheet").click();
    await expect(page.getByTestId("request-questions")).toContainText("Which page should this appear on?");
    await expect(page.getByTestId("send-answers")).toBeDisabled();
    await page.getByTestId("question-answer").fill("The orders page.");
    await page.getByTestId("send-answers").click();
    await expect(page.getByTestId("request-questions")).toHaveCount(0);
    await expect(page.getByTestId("sheet-form")).toHaveAttribute("data-source", "ai");

    // Images are optional: a screenshot goes from this browser straight to the storage, and can be removed while the sheet is open.
    await expect(page.getByRole("heading", { name: "Images (optional)" })).toBeVisible();
    await expect(page.getByTestId("request-images")).toContainText("up to 5 MB each, three at most");
    await page.getByTestId("image-input").setInputFiles({ name: "notes.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
    await expect(page.getByTestId("image-error")).toHaveText("Only PNG, JPEG and WebP images can be attached.");
    await page.getByTestId("image-input").setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
    await expect(page.getByTestId("image-error")).toHaveText("This image is larger than 5 MB.");
    await page.getByTestId("image-input").setInputFiles({ name: "orders page.png", mimeType: "image/png", buffer: PIXEL });
    await expect(page.getByTestId("request-image")).toHaveCount(1);
    await expect(page.getByTestId("image-error")).toHaveCount(0);
    const picture = page.getByTestId("request-image").locator("img");
    await expect(picture).toHaveAttribute("alt", "orders page.png");
    await expect.poll(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await page.getByTestId("remove-image").click();
    await expect(page.getByTestId("request-image")).toHaveCount(0);
    await page.getByTestId("image-input").setInputFiles({ name: "orders page.png", mimeType: "image/png", buffer: PIXEL });
    await expect(page.getByTestId("request-image")).toHaveCount(1);

    await page.getByTestId("confirm-request").click();
    await expect(stage(page)).toHaveAttribute("data-status", "building");
    // Confirmed: the image stays with the request, and can no longer be changed.
    await expect(page.getByTestId("request-image")).toHaveCount(1);
    await expect(page.getByTestId("add-image")).toHaveCount(0);
    await expect(page.getByTestId("remove-image")).toHaveCount(0);
    // The agent touched an environment file and a migration: nothing is published.
    const withImage = await agentBuilds(request, fullName, { "src/orders.js": "export const orders = [];\n", ".env.production": "A=1\n", "db/migrations/004.sql": "-- x\n" });
    // Its job found the image next to the task, under a name of ours, behind a link that works for a few minutes.
    expect(withImage.context.attachments?.map((item) => item.file)).toEqual(["image-1.png"]);
    const downloaded = await fetch(withImage.context.attachments![0]!.url);
    expect(downloaded.status).toBe(200);
    expect(Buffer.from(await downloaded.arrayBuffer()).equals(PIXEL)).toBe(true);
    await expect(stage(page)).toHaveAttribute("data-status", "failed", { timeout: 20_000 });
    await expect(page.getByTestId("request-failure")).toHaveAttribute("data-failure", "protectedPaths");
    await expect(page.getByTestId("request-failure")).toContainText("files it is not allowed to touch");
    await expect(page.getByTestId("failure-files")).toHaveText(".env.productiondb/migrations/004.sql");
    expect((await github<{ head: string }[]>("pulls", fullName)).filter((pull) => pull.head.startsWith("buildswipe/req-"))).toEqual([]);

    // "Try again": a new run; this time the repository has no preview, so the work is ready as soon as it is pushed.
    await page.getByTestId("retry-request").click();
    await expect(stage(page)).toHaveAttribute("data-status", "building");
    await agentBuilds(request, fullName, { "src/orders.js": "export const orders = [];\n" });
    await expect(stage(page)).toHaveAttribute("data-status", "ready_for_requester", { timeout: 20_000 });
    await expect(page.getByTestId("request-ready")).toContainText("no preview set up yet");
    await expect(page.getByTestId("open-request-preview")).toHaveCount(0);
    await expect(page.getByTestId("send-request")).toBeVisible();
  });

  test("when the AI cannot write the sheet, the Requester writes it; without a Claude secret the request says what to do", async ({ browser, request, baseURL }) => {
    const { admin, slug, fullName, repoId, ritaPage: page } = await workspace(browser, request, baseURL!);
    await page.goto(`/w/${slug}/requests/new`);
    await page.getByTestId("request-text").fill("AI-DOWN Add an export button to the orders page.");
    await page.getByTestId("write-sheet").click();
    await expect(page.getByTestId("sheet-form")).toHaveAttribute("data-source", "manual");
    await expect(page.getByTestId("sheet-form")).toContainText("could not be written for you this time");
    await page.getByTestId("sheet-title").fill("Export button on the orders page");
    await page.getByTestId("sheet-criteria").fill("");
    await expect(page.getByTestId("confirm-request")).toBeDisabled();
    await page.getByTestId("sheet-criteria").fill("On /orders, an Export button is visible.");
    await page.getByTestId("confirm-request").click();
    await expect(stage(page)).toHaveAttribute("data-status", "building");
    expect((await latestRun(fullName)).inputs.mode).toBe("build");

    // A colleague who never connected Claude: warned before typing, and told why the run did not start.
    const sam = person("sam");
    await acceptByApi(request, sam, await inviteByApi(request, admin, slug, sam.email, "requester"));
    const samPage = await sessionFor(browser, sam, baseURL!);
    await samPage.goto(`/w/${slug}/requests/new`);
    await expect(samPage.getByTestId("repo-not-ready")).toHaveAttribute("data-missing", "claude");
    await samPage.getByTestId("request-text").fill("Add a print button to invoices.");
    await samPage.getByTestId("write-sheet").click();
    await samPage.getByTestId("confirm-request").click();
    await expect(samPage.getByTestId("request-failure")).toHaveAttribute("data-failure", "claudeMissing");
    await expect(samPage.getByTestId("request-connect-claude")).toBeVisible();
    expect(repoId).toBeTruthy();
  });
});

test.describe("requests stay with the people they belong to", () => {
  test("another company, a colleague who only makes requests, and a Validator", async ({ browser, request, baseURL }) => {
    const { admin, rita, slug, repoId, ritaPage } = await workspace(browser, request, baseURL!);
    const created = await request.post(`/api/w/${slug}/requests`, { data: { repoId, text: WORDS }, ...as(rita) });
    expect(created.status()).toBe(200);
    const id = ((await created.json()) as { request: { id: string } }).request.id;
    const url = `/api/w/${slug}/requests/${id}`;

    // Another company: the workspace does not exist for them, nor does the request through their own.
    const eve = person("eve");
    const evil = await createWorkspaceByApi(request, eve, "Evil");
    for (const response of [
      await request.get(url, as(eve)),
      await request.post(url, { data: { action: "confirm" }, ...as(eve) }),
      await request.get(`/api/w/${evil}/requests/${id}`, as(eve)),
      await request.post(`/api/w/${evil}/requests/${id}`, { data: { action: "confirm" }, ...as(eve) }),
      await request.post(`/api/w/${evil}/requests`, { data: { repoId, text: WORDS }, ...as(eve) }),
    ]) {
      expect(response.status(), response.url()).toBe(404);
    }
    expect(((await (await request.get(`/api/w/${evil}/requests`, as(eve))).json()) as { requests: unknown[] }).requests).toEqual([]);

    // A colleague who makes requests does not see Rita's.
    const sam = person("sam");
    await acceptByApi(request, sam, await inviteByApi(request, admin, slug, sam.email, "requester"));
    expect((await request.get(url, as(sam))).status()).toBe(404);
    expect((await request.post(url, { data: { action: "confirm" }, ...as(sam) })).status()).toBe(404);
    const samPage = await sessionFor(browser, sam, baseURL!);
    await samPage.goto(`/w/${slug}/requests/${id}`);
    await expect(samPage.getByTestId("not-found")).toBeVisible();
    await expect(samPage.getByTestId("request-stage")).toHaveCount(0);
    await samPage.goto(`/w/${slug}/requests`);
    await expect(samPage.getByTestId("requests-empty")).toBeVisible();

    // A Validator sees it, cannot change it, and cannot make requests.
    const vera = person("vera");
    await acceptByApi(request, vera, await inviteByApi(request, admin, slug, vera.email, "validator"));
    expect((await request.get(url, as(vera))).status()).toBe(200);
    expect((await request.post(url, { data: { action: "confirm" }, ...as(vera) })).status()).toBe(403);
    expect((await request.put(url, { data: { spec: { title: "x", goal: "y", criteria: ["z"], outOfScope: [] } }, ...as(vera) })).status()).toBe(403);
    expect((await request.post(`/api/w/${slug}/requests`, { data: { repoId, text: WORDS }, ...as(vera) })).status()).toBe(403);
    const veraPage = await sessionFor(browser, vera, baseURL!);
    await veraPage.goto(`/w/${slug}/requests`);
    await expect(veraPage.getByTestId("request-row")).toHaveCount(1);
    await expect(veraPage.getByTestId("new-request")).toHaveCount(0);
    await veraPage.getByTestId("request-row").click();
    await expect(veraPage.getByTestId("sheet-view")).toBeVisible();
    await expect(veraPage.getByTestId("confirm-request")).toHaveCount(0);
    await veraPage.goto(`/w/${slug}/requests/new`);
    await expect(veraPage.getByTestId("not-found")).toBeVisible();

    // Shapes are checked: an unknown action or field is refused, and so is a Claude token in the text.
    expect((await request.post(url, { data: { action: "merge" }, ...as(rita) })).status()).toBe(400);
    expect((await request.post(url, { data: { action: "confirm", force: true }, ...as(rita) })).status()).toBe(400);
    const pasted = await request.post(`/api/w/${slug}/requests`, { data: { repoId, text: `Use my token sk-ant-oat01-${"Ab3_".repeat(12)}` }, ...as(rita) });
    expect(pasted.status()).toBe(422);
    await ritaPage.goto(`/w/${slug}/requests`);
    await expect(ritaPage.getByTestId("request-row")).toHaveCount(1);
  });
});
