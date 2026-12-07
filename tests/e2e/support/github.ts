import { createHmac, randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { cookieHeader, type Person } from "./session";

/**
 * The stand-in GitHub of these tests (github-server.mjs). `github()` plays
 * what happens ON GitHub, outside our app: an account exists, a person merges
 * a pull request, saves a secret, a workflow run finishes.
 */
const GITHUB_URL = () => {
  const url = process.env.E2E_GITHUB_URL;
  if (!url) throw new Error("E2E_GITHUB_URL is not set (see playwright.config.ts).");
  return url;
};

export async function github<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
  const response = await fetch(`${GITHUB_URL()}/__control`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, args }),
  });
  const answer = (await response.json()) as { result?: T; error?: string };
  if (!response.ok) throw new Error(`fake GitHub: ${answer.error}`);
  return answer.result as T;
}

type RepoSpec = {
  name: string;
  admins?: string[];
  readers?: string[];
  isPrivate?: boolean;
  protectedBranch?: boolean;
  secrets?: Array<string | { name: string; valid: boolean }>;
};

/** A GitHub account named after the person, with our App installed on these repositories. */
export async function githubAccount(who: Person, repos: RepoSpec[]) {
  return github<{ login: string; installationId: number }>("addAccount", { login: who.handle, repos });
}

/** This browser is signed in to GitHub as that person. */
export async function signInToGitHub(context: BrowserContext, who: Person): Promise<void> {
  await context.addCookies([{ name: "gh_user", value: who.handle, url: GITHUB_URL() }]);
}

/** A delivery signed with the webhook secret, exactly as GitHub sends them. */
export async function deliver(
  request: APIRequestContext,
  event: string,
  payload: unknown,
  options: { id?: string; signature?: string | null } = {},
) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) throw new Error("GITHUB_WEBHOOK_SECRET is not set (see playwright.config.ts).");
  const raw = JSON.stringify(payload);
  const signature =
    options.signature === undefined ? `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` : options.signature;
  return request.post("/api/webhooks/github", {
    data: Buffer.from(raw),
    headers: {
      "content-type": "application/json",
      "x-github-event": event,
      "x-github-delivery": options.id ?? randomUUID(),
      ...(signature ? { "x-hub-signature-256": signature } : {}),
    },
  });
}

/** Through the interface: Connect GitHub, then pick the repository. Ends on its checklist. */
export async function connectRepo(page: Page, slug: string, fullName: string): Promise<string> {
  await page.goto(`/w/${slug}/repos`);
  await page.getByTestId("connect-github").click();
  await expect(page).toHaveURL(/\/repos\?github=choose$/);
  await page.getByTestId("repo-choice").filter({ hasText: fullName }).getByTestId("repo-connect").click();
  await expect(page).toHaveURL(/\/repos\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("check-app")).toHaveAttribute("data-state", "done");
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

/** The Admin proposes the workflow files, a person merges the pull request on GitHub, GitHub tells us. */
export async function installWorkflows(
  request: APIRequestContext,
  admin: Person,
  slug: string,
  repoId: string,
  fullName: string,
): Promise<void> {
  const proposed = await request.post(`/api/w/${slug}/repos/${repoId}/setup`, { headers: cookieHeader(admin) });
  expect(proposed.status()).toBe(200);
  const number = Number(((await proposed.json()) as { url: string }).url.split("/").at(-1));
  const merged = await github<{ repositoryId: number; number: number }>("mergePull", fullName, number);
  const told = await deliver(request, "pull_request", {
    action: "closed",
    number,
    pull_request: { number, merged: true },
    repository: { id: merged.repositoryId },
  });
  expect(await told.json()).toEqual({ result: "handled" });
}

/** GitHub Actions finishes the run our app started, and GitHub tells us. */
export async function finishLatestRun(request: APIRequestContext, fullName: string): Promise<void> {
  const run = await github<{ id: number } | null>("latestRun", fullName);
  if (!run) throw new Error(`no workflow run was started in ${fullName}`);
  const payload = await github("finishRun", run.id);
  const told = await deliver(request, "workflow_run", payload);
  expect(await told.json()).toEqual({ result: "handled" });
}
