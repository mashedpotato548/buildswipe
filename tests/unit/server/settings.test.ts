import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { auditCsv } from "@/features/audit/format";
import { stagedBranch } from "@/features/requests/branch";
import { DEFAULT_PROTECTED } from "@/features/requests/protected";
import { DEFAULT_MAX_DIFF_LINES } from "@/features/repos/settings";
import { auditEvents, notifications, repos, requests } from "@/server/db/schema";
import type { Db } from "@/server/db/types";
import { AppError } from "@/server/errors";
import type { GitHub } from "@/server/github/client";
import { exportAudit, listAudit, recordAudit } from "@/server/services/audit";
import { decideCard, listCards } from "@/server/services/cards";
import { runClaudeTest, saveSecretName } from "@/server/services/claude-links";
import { completeConnect, startConnect } from "@/server/services/github-connect";
import { handleDelivery } from "@/server/services/github-webhooks";
import { acceptInvitation, inviteMember } from "@/server/services/invitations";
import { changeMemberRole, listMembers } from "@/server/services/members";
import { demoStamp, setDemo } from "@/server/services/orgs";
import { repoSettings, updateRepoSettings, type RepoSettingsInput } from "@/server/services/repo-settings";
import { connectRepo, listRepoChoices, proposeSetup, type Repo } from "@/server/services/repos";
import { confirmRequest, createRequest, getRequest, markPushed, publishChanges, sendToValidator, tickRun, type RequestDeps } from "@/server/services/requests";
import { readRunToken, runContext } from "@/server/services/workflow-jobs";
import { requireScope, type Scope, type Viewer } from "@/server/tenant";
import type { FakeGitHub } from "../../support/fake-github.mjs";
import { authorizeAs, fakeGitHub, TEST_GITHUB_APP } from "../../support/github";
import { addUser, createTestDb, twoCompanies } from "../../support/test-db";

const code = (error: unknown) => (error instanceof AppError ? error.code : error);
const rejectsWith = (expected: string) => (error: unknown) => code(error) === expected;
const APP = { slug: TEST_GITHUB_APP.slug, url: "https://buildswipe.test" };
const FULL = "alice-gh/shop";
const WORDS = "Our sales team needs a button on the orders page to export the list as a spreadsheet.";
const REPORT = { summary: "The orders page has an Export button.", technicalDetails: "- server.js", howToTest: "Press Export.", watchOutFor: "None", addedDependencies: [] };
const SERVER = readFileSync(path.join(__dirname, "../../support/fixtures/tiny-app/server.js"), "utf8");
type Task = { context: { branch: string; startFrom: string } };

/**
 * Step 8: the rules of a repository (PROMPT_MVP §6.10), the audit log
 * (§6.12) and demo mode (§6.13), against the stand-in GitHub.
 */
describe("repository rules, audit log, demo mode", () => {
  let db: Db;
  let close: () => Promise<void>;
  let fake: FakeGitHub;
  let github: GitHub;
  let world: Awaited<ReturnType<typeof twoCompanies>>;
  let acme: Scope;
  let globex: Scope;
  let rita: Scope;
  let vera: Scope;
  let veraViewer: Viewer;
  let repo: Repo;
  let deps: RequestDeps;

  async function member(role: "validator" | "requester", handle: string): Promise<{ viewer: Viewer; scope: Scope }> {
    const viewer = await addUser(db, handle);
    const invitation = await inviteMember(db, acme, { email: viewer.email, role });
    await acceptInvitation(db, viewer, invitation.id);
    return { viewer, scope: await requireScope(db, viewer, acme.orgSlug) };
  }

  beforeEach(async () => {
    vi.stubEnv("APP_SECRET", "unit-test-app-secret-unit-test-app-secret");
    vi.stubEnv("APP_URL", "https://app.test");
    ({ db, close } = await createTestDb());
    ({ fake, github } = fakeGitHub());
    world = await twoCompanies(db);
    acme = await requireScope(db, world.alice, world.acme.slug);
    globex = await requireScope(db, world.bob, world.globex.slug);
    fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
    const { url, intent } = startConnect(github, acme);
    await completeConnect(db, github, world.alice, { ...(await authorizeAs(fake, "alice-gh", url)), intent });
    const [choice] = await listRepoChoices(db, acme);
    repo = await connectRepo(db, acme, choice!.grantId);
    await proposeSetup(db, github, APP, acme, repo.id);
    fake.mergePull(FULL, 1);
    ({ scope: rita } = await member("requester", "rita"));
    ({ viewer: veraViewer, scope: vera } = await member("validator", "vera"));
    fake.setSecret(FULL, "CLAUDE_TOKEN_RITA");
    await saveSecretName(db, rita, repo.id, "CLAUDE_TOKEN_RITA");
    await runClaudeTest(db, github, rita, repo.id);
    const test = fake.latestRun(FULL)!;
    await handleDelivery(db, github, { id: `claude-${test.id}`, event: "workflow_run", payload: fake.finishRun(test.id) });
    deps = { github, sandbox: null, ai: null, push: null, storage: null, summarizer: null, appUrl: "https://app.test" };
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await close();
  });

  const current = async (): Promise<RepoSettingsInput> => {
    const view = await repoSettings(db, github, acme, repo.id);
    return { protectedPaths: view.protectedPaths, maxDiffLines: view.maxDiffLines, mergeMethod: view.mergeMethod, qaEnabled: view.qaEnabled, qaNotes: view.qaNotes, validatorIds: view.validatorIds };
  };
  const stored = async () => (await db.select().from(repos).where(eq(repos.id, repo.id)))[0]!;
  const audited = async (action: string) => (await db.select().from(auditEvents).where(eq(auditEvents.action, action))).map((item) => ({ by: item.actorId, detail: item.detail }));

  /** The agent's two jobs, then the end of the run. */
  async function agentPushes(files: Record<string, string>) {
    const run = fake.latestRun(FULL)!;
    const jobId = readRunToken((run.inputs as Record<string, string>).run_token ?? null)!;
    const task = (await runContext(db, jobId)) as Task;
    await publishChanges(db, deps, jobId, { files: Object.keys(files), report: JSON.stringify(REPORT) });
    fake.actionsPush(FULL, stagedBranch(task.context.branch), files, "main");
    await markPushed(db, deps, jobId);
    for (let attempt = 0; attempt < 40 && !(await tickRun(db, deps, jobId)).done; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    await handleDelivery(db, github, { id: `end-${run.id}`, event: "workflow_run", payload: fake.finishRun(run.id) }, new Date(), deps);
  }
  async function built(files: Record<string, string>) {
    const created = await createRequest(db, deps, rita, { repoId: repo.id, text: WORDS });
    await confirmRequest(db, deps, rita, created.id);
    await agentPushes(files);
    return getRequest(db, deps, rita, created.id);
  }
  const small = { "server.js": SERVER.replace("Tiny app is running", "Tiny app has an export button") };

  it("shows the defaults, and suggests the sensitive folders found in the repository", async () => {
    fake.actionsPush(FULL, "main", { "src/authentication/session.js": "a", "app/checkout/pay.js": "b", "src/auth/login.js": "c", "node_modules/stripe/index.js": "d", "docs/readme.md": "e" }, "main");
    const view = await repoSettings(db, github, acme, repo.id);
    expect(view).toMatchObject({ fullName: FULL, protectedPaths: [...DEFAULT_PROTECTED], maxDiffLines: DEFAULT_MAX_DIFF_LINES, mergeMethod: "squash", qaEnabled: true, qaNotes: "", validatorIds: null });
    // `src/auth` is already covered by the defaults; a dependency's folder is never suggested.
    expect(view.detected).toEqual(["app/checkout/**", "src/authentication/**"]);
    expect(view.alwaysProtected).toContain(".github/workflows/**");
    // Reviewers: the Admin and the Validator, not the Requester.
    expect(view.reviewers.map((reviewer) => reviewer.role).sort()).toEqual(["admin", "validator"]);
    // GitHub out of reach: the page still opens, without suggestions.
    expect((await repoSettings(db, null, acme, repo.id)).detected).toEqual([]);
  });

  it("only an Admin of the workspace reads or changes the rules", async () => {
    const input = await current();
    for (const scope of [rita, vera]) {
      await expect(repoSettings(db, github, scope, repo.id)).rejects.toSatisfy(rejectsWith("forbidden"));
      await expect(updateRepoSettings(db, scope, repo.id, { ...input, mergeMethod: "rebase" })).rejects.toSatisfy(rejectsWith("forbidden"));
    }
    // Another workspace's Admin: the repository does not exist for them.
    await expect(repoSettings(db, github, globex, repo.id)).rejects.toSatisfy(rejectsWith("notFound"));
    await expect(updateRepoSettings(db, globex, repo.id, { ...input, mergeMethod: "rebase" })).rejects.toSatisfy(rejectsWith("notFound"));
    expect((await stored()).mergeMethod).toBe("squash");
  });

  it("saves the rules, refuses what is not valid, and writes which settings changed in the log", async () => {
    const input = await current();
    await updateRepoSettings(db, acme, repo.id, { ...input, protectedPaths: ["  .github/** ", "", "secrets/**", "secrets/**"], maxDiffLines: 400, mergeMethod: "rebase", qaEnabled: false, qaNotes: "  Sign in as demo@example.com.\u0000 " });
    expect(await stored()).toMatchObject({ protectedPaths: [".github/**", "secrets/**"], maxDiffLines: 400, mergeMethod: "rebase", qaEnabled: false, qaNotes: "Sign in as demo@example.com.", validatorIds: null });
    expect(await audited("repo.settingsChanged")).toEqual([{ by: acme.userId, detail: { repo: FULL, changed: "protectedPaths, maxDiffLines, mergeMethod, qaEnabled, qaNotes" } }]);

    // Saving the same thing again is not an event.
    await updateRepoSettings(db, acme, repo.id, await current());
    expect(await audited("repo.settingsChanged")).toHaveLength(1);

    const next = await current();
    for (const bad of [
      { protectedPaths: ["/etc/passwd"] },
      { protectedPaths: ["../outside/**"] },
      { protectedPaths: ["a***b"] },
      { protectedPaths: Array.from({ length: 41 }, (_, index) => `folder-${index}/**`) },
      { maxDiffLines: 10 },
      { maxDiffLines: 1_000_000 },
      { maxDiffLines: 99.5 },
      { validatorIds: [] },
    ] satisfies Partial<RepoSettingsInput>[]) {
      await expect(updateRepoSettings(db, acme, repo.id, { ...next, ...bad })).rejects.toSatisfy(rejectsWith("invalid"));
    }
    expect((await stored()).maxDiffLines).toBe(400);
  });

  it("the list of Validators only names people of this workspace who may already decide", async () => {
    const input = await current();
    // A Requester, someone of another workspace, an unknown id: all refused.
    for (const id of [rita.userId, globex.userId, "00000000-0000-4000-8000-000000000000"]) {
      await expect(updateRepoSettings(db, acme, repo.id, { ...input, validatorIds: [id] })).rejects.toSatisfy(rejectsWith("invalid"));
    }
    await updateRepoSettings(db, acme, repo.id, { ...input, validatorIds: [vera.userId, vera.userId] });
    expect((await stored()).validatorIds).toEqual([vera.userId]);

    // Vera becomes a Requester: the list no longer shows her, and it gives her nothing.
    const members = await listMembers(db, acme);
    await changeMemberRole(db, acme, members.find((item) => item.userId === vera.userId)!.membershipId, "requester");
    expect((await repoSettings(db, github, acme, repo.id)).validatorIds).toEqual([]);
    const demoted = await requireScope(db, veraViewer, acme.orgSlug);
    await expect(listCards(db, deps, demoted)).rejects.toSatisfy(rejectsWith("forbidden"));
  });

  it("a repository's Validators alone get its cards, are told, and decide", async () => {
    await updateRepoSettings(db, acme, repo.id, { ...(await current()), validatorIds: [vera.userId] });
    const view = await built(small);
    await sendToValidator(db, deps, rita, view.id);

    // Only Vera is told about the card.
    expect((await db.select().from(notifications).where(eq(notifications.kind, "card.new"))).map((item) => item.userId)).toEqual([vera.userId]);
    // The Admin is not on the list: no card, and no decision, whatever the role says.
    expect(await listCards(db, deps, acme)).toEqual([]);
    await expect(decideCard(db, deps, acme, view.id, { id: "decision-admin", action: "merge", round: 0 })).rejects.toSatisfy(rejectsWith("forbidden"));
    expect(fake.pulls(FULL).find((pull) => pull.number === 2)!.merged).toBe(false);

    expect((await listCards(db, deps, vera)).map((card) => card.request?.id)).toEqual([view.id]);
    // The Admin can always put themselves back on the list: the rule is theirs to set.
    await updateRepoSettings(db, acme, repo.id, { ...(await current()), validatorIds: null });
    expect(await listCards(db, deps, acme)).toHaveLength(1);
  });

  it("the merge method of the rules is the one sent to GitHub", async () => {
    await updateRepoSettings(db, acme, repo.id, { ...(await current()), mergeMethod: "rebase" });
    const view = await built(small);
    await sendToValidator(db, deps, rita, view.id);
    expect(await decideCard(db, deps, vera, view.id, { id: "decision-rebase", action: "merge", round: 0 })).toEqual({ outcome: "done" });
    expect(fake.pulls(FULL).find((pull) => pull.number === 2)).toMatchObject({ merged: true, mergedWith: { method: "rebase" } });
    expect((await audited("request.merged"))[0]!.detail).toMatchObject({ method: "rebase" });
  });

  it("a change larger than the rules allow is not published", async () => {
    await updateRepoSettings(db, acme, repo.id, { ...(await current()), maxDiffLines: 50 });
    const big = { "notes/big.txt": Array.from({ length: 60 }, (_, index) => `line ${index}`).join("\n") };
    const refused = await built(big);
    expect(refused).toMatchObject({ status: "failed", failure: "tooLarge" });
    // Nothing reached the request's branch, and no pull request was opened.
    expect(fake.pulls(FULL)).toHaveLength(1);
    const [row] = await db.select().from(requests).where(eq(requests.id, refused.id));
    expect(row!.pullNumber).toBeNull();

    // The same rule lets a small change through.
    expect((await built(small)).status).toBe("ready_for_requester");
  });

  it("a changed rule makes the waiting cards read GitHub again", async () => {
    const view = await built(small);
    await sendToValidator(db, deps, rita, view.id);
    await listCards(db, deps, vera);
    expect((await db.select().from(requests).where(eq(requests.id, view.id)))[0]!.cardAt).not.toBeNull();
    await updateRepoSettings(db, acme, repo.id, { ...(await current()), protectedPaths: ["server.js"] });
    expect((await db.select().from(requests).where(eq(requests.id, view.id)))[0]!.cardAt).toBeNull();
    // The card now says that a protected file is in the change.
    const [card] = await listCards(db, deps, vera);
    expect(card!.risk).toMatchObject({ level: "high" });
  });

  it("the audit log tells the whole story of a request, to the people allowed to read it", async () => {
    const view = await built(small);
    await sendToValidator(db, deps, rita, view.id);
    await decideCard(db, deps, vera, view.id, { id: "decision-log", action: "merge", round: 0 });

    const { entries } = await listAudit(db, vera, null, 200);
    const story = entries.filter((entry) => entry.detail?.request === view.number).map((entry) => entry.action);
    // Newest first: requested, confirmed, pull request opened, sent, merged.
    expect(story).toEqual(["request.merged", "request.sent", "request.pullOpened", "request.confirmed", "request.created"]);
    const merged = entries.find((entry) => entry.action === "request.merged")!;
    expect(merged).toMatchObject({ actor: "vera", detail: { request: view.number, method: "squash" } });
    expect(Number.isNaN(Date.parse(merged.at))).toBe(false);

    // A Requester does not read the log; another workspace sees none of it.
    await expect(listAudit(db, rita)).rejects.toSatisfy(rejectsWith("forbidden"));
    await expect(exportAudit(db, rita)).rejects.toSatisfy(rejectsWith("forbidden"));
    const theirs = await listAudit(db, globex, null, 200);
    expect(theirs.entries.every((entry) => entry.action === "workspace.created")).toBe(true);
    expect(theirs.entries.some((entry) => entry.detail?.request !== undefined)).toBe(false);

    // The export holds the same lines, as a file a spreadsheet opens.
    const file = auditCsv(await exportAudit(db, acme));
    expect(file.startsWith("﻿\"when_utc\",\"who\",\"email\",\"action\",\"request\",\"details\"\r\n")).toBe(true);
    expect(file).toContain(`"vera","${veraViewer.email}","Merged","#${view.number}"`);
    expect(file.trimEnd().split("\r\n")).toHaveLength((await exportAudit(db, acme)).length + 1);
  });

  it("pages through the log without losing or repeating a line, and refuses a cursor it did not make", async () => {
    for (let index = 0; index < 12; index += 1) await recordAudit(db, { orgId: acme.orgId, actorId: acme.userId, action: "request.retried", detail: { request: index } });
    const all = (await listAudit(db, acme, null, 500)).entries.map((entry) => entry.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page += 1) {
      const result: Awaited<ReturnType<typeof listAudit>> = await listAudit(db, acme, cursor, 5);
      seen.push(...result.entries.map((entry) => entry.id));
      cursor = result.next;
      if (!cursor) break;
    }
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(seen.length);
    for (const bad of ["x", "2026-01-01T00:00:00.000Z_not-an-id", "nonsense_00000000-0000-4000-8000-000000000000", "'; drop table audit_events; --"]) {
      await expect(listAudit(db, acme, bad)).rejects.toSatisfy(rejectsWith("invalid"));
    }
    // A member's id in a line is shown as a name.
    const members = await listMembers(db, acme);
    await changeMemberRole(db, acme, members.find((item) => item.userId === vera.userId)!.membershipId, "requester");
    const { entries } = await listAudit(db, acme, null, 5);
    expect(entries[0]).toMatchObject({ action: "member.roleChanged", detail: { memberName: "vera", from: "validator", to: "requester" } });
  });

  it("only an Admin loads or removes demo data, and it stays in their workspace", async () => {
    expect(await demoStamp(db, acme)).toBeNull();
    for (const scope of [rita, vera]) await expect(setDemo(db, scope, true)).rejects.toSatisfy(rejectsWith("forbidden"));
    expect(await demoStamp(db, acme)).toBeNull();

    const at = new Date("2026-12-08T10:00:00Z");
    expect(await setDemo(db, acme, true, at)).toBe(at.getTime());
    expect(await demoStamp(db, vera)).toBe(at.getTime());
    expect(await demoStamp(db, globex)).toBeNull();
    // Demo cards are never real cards: the server's deck stays what GitHub says.
    expect(await listCards(db, deps, vera)).toEqual([]);

    expect(await setDemo(db, acme, false)).toBeNull();
    expect(await demoStamp(db, acme)).toBeNull();
    expect((await audited("demo.loaded")).concat(await audited("demo.removed")).map((item) => item.by)).toEqual([acme.userId, acme.userId]);
  });
});
