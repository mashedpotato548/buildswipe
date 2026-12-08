import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type APIRequestContext, type Browser } from "@playwright/test";
import { commitLocalBranch, freePort, tinyConfig } from "../../support/local-sandbox";
import { deliver, github, githubAccount, installWorkflows } from "./github";
import { addSandboxRepo, connectClaude, latestRun } from "./preview";
import { acceptByApi, cookieHeader, createWorkspaceByApi, inviteByApi, person, sessionFor, type Person } from "./session";

const as = (who: Person) => ({ headers: cookieHeader(who) });

/**
 * A workspace ready for requests: a repository connected with its workflow
 * files merged, and a Requester whose Claude secret has been tested. With
 * `preview`, the repository also has a reviewed preview configuration.
 */
export async function requestWorkspace(browser: Browser, request: APIRequestContext, baseURL: string, options: { preview?: boolean } = {}) {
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


export const AGENT_REPORT = {
  summary: "The home page now announces the export button the sales team asked for.",
  technicalDetails: "- server.js: the heading of the home page",
  howToTest: "Open the home page. Ran node --check server.js: ok.",
  watchOutFor: "None",
  addedDependencies: [],
};

type Task = {
  context: {
    branch: string;
    startFrom: "default" | "branch";
    attachments?: { file: string; url: string }[];
    task: { request: { title: string }; changes: { askedBy: string; text: string }[] };
  };
};

/**
 * Plays the two jobs of our build workflow as GitHub Actions would, step by
 * step as the workflow file is written: the task is fetched with the run
 * token, the changes are declared, pushed to the holding branch with the
 * job's own token, BuildSwipe is told, then the job asks until the preview
 * has settled and the run ends. Returns what the agent was given to read.
 */
export async function agentBuilds(request: APIRequestContext, fullName: string, files: Record<string, string>, options: { declared?: string[] } = {}): Promise<Task> {
  const run = await latestRun(fullName);
  expect(run.inputs.mode).toBe("build");
  const headers = { authorization: `Bearer ${run.inputs.run_token}` };
  const fetched = await request.get("/api/runs/context", { headers });
  expect(fetched.status()).toBe(200);
  const task = (await fetched.json()) as Task;
  const { branch, startFrom } = task.context;

  const answer = await request.post("/api/runs/publish", { data: { files: options.declared ?? Object.keys(files), report: JSON.stringify(AGENT_REPORT) }, headers });
  if (answer.status() !== 200) {
    // BuildSwipe refused the files: the job stops at that step, red.
    await deliver(request, "workflow_run", await github("finishRun", run.id, { failAt: "Check the changes with BuildSwipe" }));
    return task;
  }
  expect(Object.keys(await answer.json()).sort()).toEqual(["message", "ok"]);

  const from = startFrom === "branch" ? branch : "main";
  await github("actionsPush", fullName, branch.replace(/^buildswipe\//, "buildswipe/staged/"), files, from);
  const dir = process.env.E2E_SANDBOX_DIR;
  if (!dir) throw new Error("E2E_SANDBOX_DIR is not set (see playwright.config.ts).");
  commitLocalBranch(dir, fullName, branch, files, from === "main");

  expect((await request.post("/api/runs/pushed", { data: {}, headers })).status()).toBe(200);
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const tick = await request.post("/api/runs/tick", { data: {}, headers });
    if (tick.ok() && ((await tick.json()) as { done: boolean }).done) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await deliver(request, "workflow_run", await github("finishRun", run.id));
  return task;
}

type Verdict = { result: "passed" | "failed" | "blocked"; reason?: string; filmed?: boolean };
type QaTask = { kind: string; context: { title: string; criteria: string[]; minutes: number } };

const SAMPLE = (name: string) => readFileSync(path.join(__dirname, "../../../public/demo/qa", name));

/**
 * Plays the QA job as GitHub Actions would, step by step as the workflow
 * file is written: the criteria are fetched with the run token, the preview
 * is opened, each recording goes to the storage through its one-time link,
 * the report is sent, the run ends. The browser driver and the conversion to
 * video run for real in tests/unit/qa-runner.test.ts; here the recordings are
 * the sample ones. With `failAt`, the run dies at that step and reports nothing.
 */
export async function agentTests(request: APIRequestContext, fullName: string, verdicts: Verdict[], options: { failAt?: string } = {}): Promise<QaTask> {
  const run = await latestRun(fullName);
  expect(run.inputs.mode).toBeUndefined();
  expect(run.inputs.group).toMatch(/^req-/);
  const headers = { authorization: `Bearer ${run.inputs.run_token}` };
  const fetched = await request.get("/api/runs/context", { headers });
  expect(fetched.status()).toBe(200);
  const task = (await fetched.json()) as QaTask;
  expect(task.kind).toBe("qa");
  if (options.failAt) {
    await deliver(request, "workflow_run", await github("finishRun", run.id, { failAt: options.failAt }));
    return task;
  }

  // "Open the preview": the link passes the gate once, and the page behind it is the request's branch.
  const start = await request.post("/api/runs/qa/start", { data: {}, headers });
  expect(start.status()).toBe(200);
  const { url } = (await start.json()) as { url: string };
  const entered = await fetch(url, { redirect: "manual" });
  expect(entered.status).toBe(302);

  const criteria = [];
  for (const [index, verdict] of verdicts.entries()) {
    const filmed = verdict.filmed !== false;
    if (filmed) {
      for (const [kind, file, type] of [["video", "csv-button.mp4", "video/mp4"], ["poster", "csv-button.jpg", "image/jpeg"]] as const) {
        const ticket = await request.post("/api/runs/qa/upload", { data: { index, kind }, headers });
        expect(ticket.status()).toBe(200);
        const { upload } = (await ticket.json()) as { upload: { url: string; method: string; headers: Record<string, string> } };
        expect(upload.headers["content-type"]).toBe(type);
        const sent = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: new Uint8Array(SAMPLE(file)) });
        expect(sent.status).toBe(200);
      }
    }
    criteria.push({
      index,
      result: verdict.result,
      reason: verdict.reason ?? null,
      attempts: 1,
      steps: filmed ? [{ atSec: 0.3, label: "Open the application" }, { atSec: 2.4, label: "Look at the home page" }] : [],
      durationSec: filmed ? 6 : 0,
      video: filmed,
      poster: filmed,
    });
  }
  const report = await request.post("/api/runs/qa/result", { data: { criteria }, headers });
  expect(report.status()).toBe(200);
  await deliver(request, "workflow_run", await github("finishRun", run.id));
  return task;
}
