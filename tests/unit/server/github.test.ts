import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { TEST_TIMEOUT_MS } from "@/features/github/run-result";
import { BUILD_WORKFLOW_FILE, QA_WORKFLOW_FILE, SETUP_BRANCH, workflowPath } from "@/features/github/workflows";
import { auditEvents, claudeLinks, githubRepoGrants, orgs, repos } from "@/server/db/schema";
import type { Db } from "@/server/db/types";
import { AppError } from "@/server/errors";
import type { GitHub } from "@/server/github/client";
import { isValidSignature, signBody } from "@/server/github/signature";
import { RATE_RULES } from "@/server/rate-limit";
import { listMemberClaude, myClaudeLink, runClaudeTest, saveSecretName } from "@/server/services/claude-links";
import { completeConnect, startConnect } from "@/server/services/github-connect";
import { handleDelivery } from "@/server/services/github-webhooks";
import { acceptInvitation, inviteMember } from "@/server/services/invitations";
import {
  connectRepo,
  disconnectRepo,
  getRepo,
  listRepoChoices,
  listRepos,
  proposeSetup,
  repoStatus,
} from "@/server/services/repos";
import { requireScope, type Scope, type Viewer } from "@/server/tenant";
import type { FakeGitHub } from "../../support/fake-github.mjs";
import { authorizeAs, fakeGitHub, TEST_GITHUB_APP } from "../../support/github";
import { addUser, createTestDb, twoCompanies } from "../../support/test-db";

const code = (error: unknown) => (error instanceof AppError ? error.code : error);
const rejectsWith = (expected: string) => (error: unknown) => code(error) === expected;
const SLUG = TEST_GITHUB_APP.slug;
const APP = { slug: SLUG, url: "https://buildswipe.test" };

describe("GitHub connection", () => {
  let db: Db;
  let close: () => Promise<void>;
  let fake: FakeGitHub;
  let github: GitHub;
  let world: Awaited<ReturnType<typeof twoCompanies>>;
  let acme: Scope;
  let globex: Scope;

  beforeEach(async () => {
    vi.stubEnv("APP_SECRET", "unit-test-app-secret-unit-test-app-secret");
    vi.stubEnv("APP_URL", "https://app.test");
    ({ db, close } = await createTestDb());
    ({ fake, github } = fakeGitHub());
    world = await twoCompanies(db);
    acme = await requireScope(db, world.alice, world.acme.slug);
    globex = await requireScope(db, world.bob, world.globex.slug);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await close();
  });

  /** The whole "Connect GitHub" round trip for one person, as their browser would do it. */
  async function authorize(viewer: Viewer, scope: Scope, login: string) {
    const { url, intent } = startConnect(github, scope);
    const back = await authorizeAs(fake, login, url);
    return completeConnect(db, github, viewer, { ...back, intent });
  }

  async function connect(viewer: Viewer, scope: Scope, login: string, fullName: string) {
    await authorize(viewer, scope, login);
    const choice = (await listRepoChoices(db, scope)).find((candidate) => candidate.fullName === fullName);
    if (!choice) throw new Error(`no grant for ${fullName}`);
    return connectRepo(db, scope, choice.grantId);
  }

  async function addMember(admin: Scope, handle: string, role: "admin" | "validator" | "requester") {
    const person = await addUser(db, handle);
    const invitation = await inviteMember(db, admin, { email: person.email, role });
    await acceptInvitation(db, person, invitation.id);
    return { person, scope: await requireScope(db, person, admin.orgSlug) };
  }

  /** A repository connected to Acme with the workflow files merged. */
  async function readyRepo(secrets: Array<string | { name: string; valid: boolean }> = []) {
    fake.addAccount({ login: "alice-gh", repos: [{ name: "shop", secrets }] });
    const repo = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
    await proposeSetup(db, github, APP, acme, repo.id);
    fake.mergePull("alice-gh/shop", 1);
    return repo;
  }

  describe("choosing repositories", () => {
    it("offers only repositories GitHub says the person administers", async () => {
      const { installationId } = fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }, { name: "site" }] });
      // A company repository where Alice can only read.
      fake.addRepo(installationId, { owner: "alice-gh", name: "payroll", admins: ["boss"], readers: ["alice-gh"] });

      const outcome = await authorize(world.alice, acme, "alice-gh");
      expect(outcome).toEqual({ ok: true, slug: world.acme.slug, found: 2 });
      expect((await listRepoChoices(db, acme)).map((choice) => choice.fullName)).toEqual(["alice-gh/shop", "alice-gh/site"]);
    });

    it("refuses a callback that this browser, or this person, did not start", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      const { url, intent } = startConnect(github, acme);
      const back = await authorizeAs(fake, "alice-gh", url);

      // No cookie, a cookie made for Bob, a state from another flow, a forged state.
      const other = startConnect(github, acme);
      const otherState = new URL(other.url).searchParams.get("state");
      const attempts = [
        completeConnect(db, github, world.alice, { ...back, intent: null }),
        completeConnect(db, github, world.bob, { ...back, intent }),
        completeConnect(db, github, world.alice, { ...back, state: otherState, intent }),
        completeConnect(db, github, world.alice, { ...back, state: `${back.state}x`, intent }),
        completeConnect(db, github, world.alice, { ...back, intent: `${intent}x` }),
      ];
      for (const outcome of await Promise.all(attempts)) expect(outcome.ok).toBe(false);
      expect(await db.select().from(githubRepoGrants)).toHaveLength(0);

      // An expired intent is refused too.
      const late = new Date(Date.now() + 31 * 60_000);
      expect((await completeConnect(db, github, world.alice, { ...back, intent }, late)).ok).toBe(false);
    });

    it("works without a state after an installation, and still connects nothing by itself", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      const { url, intent } = startConnect(github, acme);
      const back = await authorizeAs(fake, "alice-gh", url);
      const outcome = await completeConnect(db, github, world.alice, { ...back, state: null, intent });
      expect(outcome.ok).toBe(true);
      expect(await listRepos(db, acme)).toHaveLength(0);
    });

    it("reports a refusal on GitHub's side without failing", async () => {
      const { url, intent } = startConnect(github, acme);
      const back = await authorizeAs(fake, "nobody", url); // not signed in on GitHub: access_denied
      expect(await completeConnect(db, github, world.alice, { ...back, intent })).toEqual({
        ok: false,
        slug: world.acme.slug,
        reason: "denied",
      });
    });

    it("uses each code once, and lets only an Admin start or connect", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      const { url, intent } = startConnect(github, acme);
      const back = await authorizeAs(fake, "alice-gh", url);
      expect((await completeConnect(db, github, world.alice, { ...back, intent })).ok).toBe(true);
      expect((await completeConnect(db, github, world.alice, { ...back, intent })).ok).toBe(false);

      const { scope: requester } = await addMember(acme, "rita", "requester");
      expect(() => startConnect(github, requester)).toThrowError(AppError);
      const [choice] = await listRepoChoices(db, acme);
      await expect(connectRepo(db, requester, choice!.grantId)).rejects.toSatisfy(rejectsWith("forbidden"));
      await expect(listRepoChoices(db, requester)).rejects.toSatisfy(rejectsWith("forbidden"));
    });

    it("connects a chosen repository once, with an audit line", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      const repo = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
      expect(repo.orgId).toBe(acme.orgId);
      expect((await listRepoChoices(db, acme))[0]!.taken).toBe("here");
      const [choice] = await listRepoChoices(db, acme);
      await expect(connectRepo(db, acme, choice!.grantId)).rejects.toSatisfy(rejectsWith("conflict"));
      const audit = await db.select().from(auditEvents).where(eq(auditEvents.action, "repo.connected"));
      expect(audit).toHaveLength(1);
      expect(audit[0]!.detail).toEqual({ repo: "alice-gh/shop" });
    });

    it("lets a grant expire", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      await authorize(world.alice, acme, "alice-gh");
      const [choice] = await listRepoChoices(db, acme);
      const later = new Date(Date.now() + 16 * 60_000);
      expect(await listRepoChoices(db, acme, later)).toHaveLength(0);
      await expect(connectRepo(db, acme, choice!.grantId, later)).rejects.toSatisfy(rejectsWith("notFound"));
    });
  });

  describe("isolation between companies (PROMPT_MVP §7)", () => {
    it("never lets one company use another's proof, repository or Claude link", async () => {
      fake.addAccount({ login: "bob-gh", repos: [{ name: "erp", secrets: ["CLAUDE_TOKEN_BOB"] }] });
      const erp = await connect(world.bob, globex, "bob-gh", "bob-gh/erp");
      await saveSecretName(db, globex, erp.id, "CLAUDE_TOKEN_BOB");

      // Alice tries Bob's grant, then every action on Bob's repository through her own workspace.
      const [bobGrant] = await db.select().from(githubRepoGrants);
      await expect(connectRepo(db, acme, bobGrant!.id)).rejects.toSatisfy(rejectsWith("notFound"));
      const attempts = [
        getRepo(db, acme, erp.id),
        repoStatus(db, github, acme, erp.id),
        disconnectRepo(db, acme, erp.id),
        proposeSetup(db, github, APP, acme, erp.id),
        saveSecretName(db, acme, erp.id, "CLAUDE_TOKEN_ALICE"),
        runClaudeTest(db, github, acme, erp.id),
        myClaudeLink(db, github, acme, erp.id),
        listMemberClaude(db, acme, erp.id),
      ];
      for (const attempt of attempts) await expect(attempt).rejects.toSatisfy(rejectsWith("notFound"));
      expect(await listRepos(db, acme)).toHaveLength(0);
      // Nothing was asked of GitHub on Alice's behalf about that repository.
      expect(fake.calls.filter((call) => call.includes("/repos/bob-gh/erp"))).toHaveLength(0);
      expect((await getRepo(db, globex, erp.id)).removedAt).toBeNull();
    });

    it("says a repository is taken without saying by whom, and refuses to connect it twice", async () => {
      const { installationId } = fake.addAccount({ login: "bob-gh", repos: [] });
      fake.addRepo(installationId, { owner: "bob-gh", name: "shared", admins: ["bob-gh", "alice-gh"] });
      fake.users.set("alice-gh", { login: "alice-gh", token: "ghu_alice" });
      await connect(world.bob, globex, "bob-gh", "bob-gh/shared");

      await authorize(world.alice, acme, "alice-gh");
      const [choice] = await listRepoChoices(db, acme);
      expect(choice).toMatchObject({ fullName: "bob-gh/shared", taken: "elsewhere" });
      expect(JSON.stringify(choice)).not.toContain(world.globex.slug);
      await expect(connectRepo(db, acme, choice!.grantId)).rejects.toSatisfy(rejectsWith("conflict"));
    });
  });

  describe("setup pull request and checklist", () => {
    it("opens one pull request with both workflow files, and turns green once a human merged it", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop", protectedBranch: true }] });
      const repo = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");

      let status = await repoStatus(db, github, acme, repo.id);
      const states = () => Object.fromEntries(status.checklist.map((item) => [item.key, item.state]));
      expect(states()).toEqual({ app: "done", workflows: "todo", claude: "todo", preview: "advice", branch: "done" });

      const first = await proposeSetup(db, github, APP, acme, repo.id);
      const again = await proposeSetup(db, github, APP, acme, repo.id);
      expect(again.url).toBe(first.url);
      const onGitHub = fake.repo("alice-gh/shop");
      expect(onGitHub.pulls).toHaveLength(1);
      expect(onGitHub.pulls[0]).toMatchObject({ head: SETUP_BRANCH, base: "main", state: "open" });
      expect([...onGitHub.branches.get(SETUP_BRANCH).files.keys()].sort()).toEqual(
        [workflowPath(BUILD_WORKFLOW_FILE), workflowPath(QA_WORKFLOW_FILE)].sort(),
      );
      // Nothing was written to the default branch: merging is a human's act on GitHub.
      expect(onGitHub.branches.get("main").files.size).toBe(0);

      status = await repoStatus(db, github, acme, repo.id);
      expect(states().workflows).toBe("waiting");
      expect(status.setupPullUrl).toBe(first.url);

      const merged = fake.mergePull("alice-gh/shop", 1);
      await handleDelivery(db, github, {
        id: "delivery-merge",
        event: "pull_request",
        payload: { action: "closed", number: merged.number, pull_request: { number: merged.number }, repository: { id: merged.repositoryId } },
      });
      status = await repoStatus(db, github, acme, repo.id);
      expect(states().workflows).toBe("done");
      expect(status.setupPullUrl).toBeNull();
      expect(status.ready).toBe(false); // still no Claude secret
    });

    it("is for Admins only and is rate limited", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      const repo = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
      const { scope: validator } = await addMember(acme, "vera", "validator");
      await expect(proposeSetup(db, github, APP, validator, repo.id)).rejects.toSatisfy(rejectsWith("forbidden"));
      await expect(disconnectRepo(db, validator, repo.id)).rejects.toSatisfy(rejectsWith("forbidden"));

      for (let i = 0; i < RATE_RULES.proposeSetup.limit; i += 1) await proposeSetup(db, github, APP, acme, repo.id);
      await expect(proposeSetup(db, github, APP, acme, repo.id)).rejects.toSatisfy(rejectsWith("rateLimited"));
    });

    it("shows the App as not installed when GitHub no longer lets us in", async () => {
      const { installationId } = fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      const repo = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
      fake.uninstall(installationId);
      const status = await repoStatus(db, github, acme, repo.id);
      expect(status.checklist.find((item) => item.key === "app")!.state).toBe("todo");
    });

    it("keeps a disconnected repository out of reach, and lets it be connected again", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      const repo = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
      await disconnectRepo(db, acme, repo.id);
      await expect(getRepo(db, acme, repo.id)).rejects.toSatisfy(rejectsWith("notFound"));
      const again = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
      expect(again.id).not.toBe(repo.id);
    });
  });

  describe("Connect Claude (PROMPT_MVP §5.1)", () => {
    it("stores the name of a secret, never anything else", async () => {
      const repo = await readyRepo();
      const link = await saveSecretName(db, acme, repo.id, " claude_token_alice ");
      expect(link).toMatchObject({ secretName: "CLAUDE_TOKEN_ALICE", status: "untested", mode: "subscription" });

      const token = "sk-ant-oat01-" + "a".repeat(48);
      for (const bad of [token, "AWS_SECRET_ACCESS_KEY", "GITHUB_TOKEN", "", "CLAUDE_TOKEN_" + "X".repeat(60)]) {
        await expect(saveSecretName(db, acme, repo.id, bad), bad).rejects.toSatisfy(rejectsWith("invalid"));
      }
      const stored = JSON.stringify(await db.select().from(claudeLinks));
      expect(stored).not.toContain("sk-ant");
      expect(JSON.stringify(await db.select().from(auditEvents))).not.toContain("sk-ant");
    });

    it("gives each secret to one person, and no link to someone who cannot create requests", async () => {
      const repo = await readyRepo();
      const { scope: rita } = await addMember(acme, "rita", "requester");
      const { scope: vera } = await addMember(acme, "vera", "validator");
      await saveSecretName(db, acme, repo.id, "CLAUDE_TOKEN_ALICE");
      await expect(saveSecretName(db, rita, repo.id, "CLAUDE_TOKEN_ALICE")).rejects.toSatisfy(rejectsWith("conflict"));
      await saveSecretName(db, rita, repo.id, "CLAUDE_TOKEN_RITA");
      await expect(saveSecretName(db, vera, repo.id, "CLAUDE_TOKEN_VERA")).rejects.toSatisfy(rejectsWith("forbidden"));
      await expect(runClaudeTest(db, github, vera, repo.id)).rejects.toSatisfy(rejectsWith("forbidden"));

      const members = await listMemberClaude(db, acme, repo.id);
      expect(members.map((member) => [member.email, member.status])).toEqual([
        ["alice@example.com", "untested"],
        ["rita@example.com", "untested"],
      ]);
      await expect(listMemberClaude(db, rita, repo.id)).rejects.toSatisfy(rejectsWith("forbidden"));
    });

    async function test(repoId: string, scope = acme) {
      const started = await runClaudeTest(db, github, scope, repoId);
      expect(started.status).toBe("testing");
      const run = fake.latestRun("alice-gh/shop")!;
      const payload = fake.finishRun(run.id);
      const result = await handleDelivery(db, github, { id: `delivery-${run.id}`, event: "workflow_run", payload });
      return { run, payload, result, link: await myClaudeLink(db, github, scope, repoId) };
    }

    it("turns green when Claude answers in the repository's own Actions", async () => {
      const repo = await readyRepo(["CLAUDE_TOKEN_ALICE"]);
      await saveSecretName(db, acme, repo.id, "CLAUDE_TOKEN_ALICE");
      const { run, result, link } = await test(repo.id);
      // What we sent to GitHub: a mode, a reference, a mode of credential and the NAME of the secret.
      expect(Object.keys(run.inputs).sort()).toEqual(["claude_secret", "credential_mode", "mode", "ref"]);
      expect(run.inputs).toMatchObject({ mode: "test", credential_mode: "subscription", claude_secret: "CLAUDE_TOKEN_ALICE" });
      expect(result).toBe("handled");
      expect(link).toMatchObject({ status: "ok", failure: null });
      expect(link.runUrl).toContain(`/actions/runs/${run.id}`);
      expect((await repoStatus(db, github, acme, repo.id)).ready).toBe(true);
    });

    it("explains a red result: secret missing, token refused, workflow not merged", async () => {
      const repo = await readyRepo([{ name: "CLAUDE_TOKEN_EXPIRED", valid: false }]);
      await saveSecretName(db, acme, repo.id, "CLAUDE_TOKEN_ALICE");
      expect((await test(repo.id)).link).toMatchObject({ status: "failed", failure: "secretMissing" });

      await saveSecretName(db, acme, repo.id, "CLAUDE_TOKEN_EXPIRED");
      expect((await test(repo.id)).link).toMatchObject({ status: "failed", failure: "claudeRejected" });

      fake.addRepo(fake.repo("alice-gh/shop").installationId, { owner: "alice-gh", name: "fresh" });
      const fresh = await connect(world.alice, acme, "alice-gh", "alice-gh/fresh");
      await saveSecretName(db, acme, fresh.id, "CLAUDE_TOKEN_ALICE");
      expect(await runClaudeTest(db, github, acme, fresh.id)).toMatchObject({ status: "failed", failure: "workflowMissing" });
    });

    it("needs a secret name first, and limits how often a test can run", async () => {
      const repo = await readyRepo(["CLAUDE_TOKEN_ALICE"]);
      await expect(runClaudeTest(db, github, acme, repo.id)).rejects.toSatisfy(rejectsWith("invalid"));
      await saveSecretName(db, acme, repo.id, "CLAUDE_TOKEN_ALICE");
      for (let i = 0; i < RATE_RULES.claudeTest.limit; i += 1) await runClaudeTest(db, github, acme, repo.id);
      await expect(runClaudeTest(db, github, acme, repo.id)).rejects.toSatisfy(rejectsWith("rateLimited"));
    });

    it("ignores a webhook received twice, an older run, and a run from another repository", async () => {
      const repo = await readyRepo(["CLAUDE_TOKEN_ALICE"]);
      await saveSecretName(db, acme, repo.id, "CLAUDE_TOKEN_ALICE");
      const first = await test(repo.id);
      expect(await handleDelivery(db, github, { id: `delivery-${first.run.id}`, event: "workflow_run", payload: first.payload })).toBe("duplicate");

      // A second test is running; the first run's result arrives again under a new delivery id.
      fake.setSecret("alice-gh/shop", "CLAUDE_TOKEN_ALICE", { valid: false });
      await runClaudeTest(db, github, acme, repo.id);
      expect(await handleDelivery(db, github, { id: "replay", event: "workflow_run", payload: first.payload })).toBe("ignored");
      expect((await myClaudeLink(db, github, acme, repo.id)).status).toBe("testing");

      // The same title coming from a repository that is not the link's.
      const second = fake.latestRun("alice-gh/shop")!;
      const forged = { ...fake.finishRun(second.id), repository: { id: 1 } };
      expect(await handleDelivery(db, github, { id: "forged", event: "workflow_run", payload: forged })).toBe("ignored");
      expect((await myClaudeLink(db, github, acme, repo.id)).status).toBe("testing");
    });

    it("settles by asking GitHub when the webhook never comes, and gives up after ten minutes", async () => {
      const repo = await readyRepo(["CLAUDE_TOKEN_ALICE"]);
      await saveSecretName(db, acme, repo.id, "CLAUDE_TOKEN_ALICE");
      const start = new Date();
      await runClaudeTest(db, github, acme, repo.id, start);
      fake.finishRun(fake.latestRun("alice-gh/shop")!.id);
      const at = (ms: number) => new Date(start.getTime() + ms);
      expect((await myClaudeLink(db, github, acme, repo.id, at(5_000))).status).toBe("testing");
      expect((await myClaudeLink(db, github, acme, repo.id, at(25_000))).status).toBe("ok");

      await runClaudeTest(db, github, acme, repo.id, start); // never finishes
      expect((await myClaudeLink(db, github, acme, repo.id, at(60_000))).status).toBe("testing");
      expect(await myClaudeLink(db, github, acme, repo.id, at(TEST_TIMEOUT_MS + 1_000))).toMatchObject({
        status: "failed",
        failure: "timedOut",
      });
    });

    it("uses the customer's single API key secret in api_key mode", async () => {
      const repo = await readyRepo(["ANTHROPIC_API_KEY"]);
      await db.update(orgs).set({ credentialMode: "api_key" }).where(eq(orgs.id, acme.orgId));
      const { run, link } = await test(repo.id);
      expect(run.inputs).toMatchObject({ credential_mode: "api_key", claude_secret: "" });
      expect(link).toMatchObject({ status: "ok", secretName: "ANTHROPIC_API_KEY", mode: "api_key" });
    });
  });

  describe("webhooks", () => {
    it("accepts only bodies signed with our secret", () => {
      const body = JSON.stringify({ action: "completed" });
      const good = signBody("secret-one", body);
      expect(isValidSignature("secret-one", body, good)).toBe(true);
      expect(isValidSignature("secret-two", body, good)).toBe(false);
      expect(isValidSignature("secret-one", `${body} `, good)).toBe(false);
      for (const bad of [null, "", "sha256=", "sha1=abc", good.replace("sha256=", ""), `${good}00`, "sha256=zz"]) {
        expect(isValidSignature("secret-one", body, bad), String(bad)).toBe(false);
      }
    });

    it("disconnects repositories when the App is uninstalled or loses a repository", async () => {
      const { installationId } = fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }, { name: "site" }] });
      const shop = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
      await connect(world.alice, acme, "alice-gh", "alice-gh/site");

      await handleDelivery(db, github, {
        id: "d1",
        event: "installation_repositories",
        payload: { action: "removed", repositories_removed: [{ id: shop.githubRepoId }], installation: { id: installationId } },
      });
      expect((await listRepos(db, acme)).map((repo) => repo.name)).toEqual(["site"]);

      await handleDelivery(db, github, { id: "d2", event: "installation", payload: { action: "deleted", installation: { id: installationId } } });
      expect(await listRepos(db, acme)).toHaveLength(0);
      const all = await db.select().from(repos);
      expect(all.every((repo) => repo.removedAt !== null)).toBe(true);
      // Nor can they still be picked from the list GitHub confirmed a few minutes ago.
      expect(await listRepoChoices(db, acme)).toHaveLength(0);
      expect(await db.select().from(githubRepoGrants)).toHaveLength(0);
    });

    it("stores nothing free-form from a payload, so a token written in a pull request never reaches our database", async () => {
      fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
      const shop = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
      const { url } = await proposeSetup(db, github, APP, acme, shop.id);
      const number = Number(url.split("/").at(-1));
      const token = `sk-ant-oat01-${"Ab3_".repeat(12)}`;
      const result = await handleDelivery(db, github, {
        id: "leak-1",
        event: "pull_request",
        payload: {
          action: "closed",
          number,
          pull_request: { number, title: token, body: `my key is ${token}`, user: { login: token } },
          repository: { id: shop.githubRepoId, full_name: token },
          sender: { login: token },
        },
      });
      expect(result).toBe("handled");
      // Every row of every table, as text.
      const read = async <Row>(query: ReturnType<typeof sql>) => ((await db.execute(query)) as unknown as { rows: Row[] }).rows;
      const tables = await read<{ table_name: string }>(
        sql`select table_name from information_schema.tables where table_schema = 'public'`,
      );
      expect(tables.length).toBeGreaterThan(8);
      for (const { table_name: table } of tables) {
        const rows = await read<{ row: string }>(sql`select row_to_json(t)::text as row from ${sql.identifier(table)} t`);
        for (const { row } of rows) expect(row, table).not.toContain("sk-ant-");
      }
    });

    it("shrugs at payloads it does not understand", async () => {
      for (const [index, payload] of [null, "text", [], {}, { action: "completed" }, { action: "completed", workflow_run: "x" }].entries()) {
        for (const event of ["workflow_run", "installation", "installation_repositories", "pull_request", "star"]) {
          expect(await handleDelivery(db, github, { id: `junk-${index}-${event}`, event, payload })).toBe("ignored");
        }
      }
    });
  });
});
