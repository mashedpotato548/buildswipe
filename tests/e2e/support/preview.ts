import { expect, type APIRequestContext } from "@playwright/test";
import { addLocalRepo } from "../../support/local-sandbox";
import { deliver, finishLatestRun, github } from "./github";
import { cookieHeader, type Person } from "./session";

/** Puts the tiny fixture application where the stand-in sandbox fetches this repository's code. */
export function addSandboxRepo(fullName: string): void {
  const dir = process.env.E2E_SANDBOX_DIR;
  if (!dir) throw new Error("E2E_SANDBOX_DIR is not set (see playwright.config.ts).");
  addLocalRepo(dir, fullName);
}

/** The Admin saves the name of their Claude secret and the connection test comes back green. */
export async function connectClaude(request: APIRequestContext, who: Person, slug: string, repoId: string, fullName: string): Promise<void> {
  const secretName = "CLAUDE_TOKEN_ADMIN";
  await github("setSecret", fullName, secretName);
  const headers = cookieHeader(who);
  expect((await request.put(`/api/w/${slug}/repos/${repoId}/claude`, { data: { secretName }, headers })).status()).toBe(200);
  expect((await request.post(`/api/w/${slug}/repos/${repoId}/claude/test`, { headers })).status()).toBe(200);
  await finishLatestRun(request, fullName);
}

type Run = { id: number; inputs: Record<string, string> };

/** The run our app just started in this repository, with the inputs it was given. */
export async function latestRun(fullName: string): Promise<Run> {
  const run = await github<Run | null>("latestRun", fullName);
  if (!run) throw new Error(`no workflow run was started in ${fullName}`);
  return run;
}

/**
 * Plays the configuration job as GitHub Actions would: it reads its task
 * with the run token, sends the agent's answer, ends, and GitHub tells us.
 * Returns what the job was given to read.
 */
export async function agentAnswers(request: APIRequestContext, fullName: string, answer: unknown): Promise<unknown> {
  const run = await latestRun(fullName);
  expect(run.inputs.mode).toBe("preview-config");
  const headers = { authorization: `Bearer ${run.inputs.run_token}` };
  const task = await request.get("/api/runs/context", { headers });
  expect(task.status()).toBe(200);
  const sent = await request.post("/api/runs/result", { data: answer, headers });
  expect(sent.status()).toBe(200);
  await deliver(request, "workflow_run", await github("finishRun", run.id));
  return task.json();
}
