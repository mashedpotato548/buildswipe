import { expect, type APIRequestContext } from "@playwright/test";
import { commitLocalBranch } from "../../support/local-sandbox";
import { deliver, github } from "./github";
import { latestRun } from "./preview";

export const AGENT_REPORT = {
  summary: "The home page now announces the export button the sales team asked for.",
  technicalDetails: "- server.js: the heading of the home page",
  howToTest: "Open the home page. Ran node --check server.js: ok.",
  watchOutFor: "None",
  addedDependencies: [],
};

type Task = { context: { branch: string; startFrom: "default" | "branch"; task: { request: { title: string }; changes: { askedBy: string; text: string }[] } } };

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
