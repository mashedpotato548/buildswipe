import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import {
  connectRepo,
  deliver,
  finishLatestRun,
  github,
  githubAccount,
  installWorkflows,
  signInToGitHub,
} from "./support/github";
import {
  acceptByApi,
  cookieHeader,
  createWorkspaceByApi,
  inviteByApi,
  person,
  sessionFor,
  signIn,
  type Person,
} from "./support/session";

const as = (who: Person) => ({ headers: cookieHeader(who) });

test.describe("connecting a repository (PROMPT_MVP §6.2)", () => {
  test("an Admin connects GitHub, picks a repository and gets the workflow files in by pull request", async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, "Acme");
    await githubAccount(admin, [
      { name: "shop" },
      // Visible to the Admin on GitHub, but not theirs to administer: never offered.
      { name: "vendor", admins: ["someone-else"], readers: [admin.handle] },
    ]);
    await signIn(context, admin, baseURL!);
    await signInToGitHub(context, admin);

    await page.goto(`/w/${slug}/settings`);
    await page.getByTestId("open-repos").click();
    await expect(page.getByTestId("repos-empty")).toBeVisible();

    await page.getByTestId("connect-github").click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/repos\\?github=choose$`));
    await expect(page.getByTestId("repo-choice")).toHaveCount(1);
    await expect(page.getByTestId("repo-choice")).toContainText(`${admin.handle}/shop`);
    await expect(page.getByTestId("repo-choice")).toContainText("Private");

    await page.getByTestId("repo-connect").click();
    await expect(page).toHaveURL(/\/repos\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${admin.handle}/shop`);
    await expect(page.getByTestId("check-app")).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("check-workflows")).toHaveAttribute("data-state", "todo");
    await expect(page.getByTestId("check-claude")).toHaveAttribute("data-state", "todo");
    await expect(page.getByTestId("check-preview")).toHaveAttribute("data-state", "advice");
    await expect(page.getByTestId("check-branch")).toHaveAttribute("data-state", "advice");
    await expect(page.getByTestId("checklist")).toHaveAttribute("data-ready", "false");

    // BuildSwipe proposes; it does not merge.
    await page.getByTestId("propose-setup").click();
    await expect(page.getByTestId("check-workflows")).toHaveAttribute("data-state", "waiting");
    await expect(page.getByTestId("open-pull")).toHaveAttribute("href", new RegExp(`/${admin.handle}/shop/pull/1$`));
    await expect(page.getByTestId("propose-setup")).toHaveCount(0);

    // The CTO merges on GitHub; the line turns green on its own.
    const merged = await github<{ repositoryId: number }>("mergePull", `${admin.handle}/shop`, 1);
    await deliver(request, "pull_request", {
      action: "closed",
      number: 1,
      pull_request: { number: 1, merged: true },
      repository: { id: merged.repositoryId },
    });
    await expect(page.getByTestId("check-workflows")).toHaveAttribute("data-state", "done", { timeout: 15_000 });

    await page.goto(`/w/${slug}/repos`);
    await expect(page.getByTestId("repo")).toContainText(`${admin.handle}/shop`);
    await expect(page.getByTestId("repo-choice")).toContainText("Connected");
  });

  test("a protected default branch shows as done, an unprotected one as advice only", async ({ page, context, request, baseURL }) => {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, "Careful");
    await githubAccount(admin, [{ name: "api", protectedBranch: true }]);
    await signIn(context, admin, baseURL!);
    await signInToGitHub(context, admin);
    await connectRepo(page, slug, `${admin.handle}/api`);
    await expect(page.getByTestId("check-branch")).toHaveAttribute("data-state", "done");
  });

  test("refusing on GitHub, or having the app installed nowhere, is explained", async ({ page, context, request, baseURL }) => {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, "Hesitant");
    await signIn(context, admin, baseURL!);

    // Not signed in on GitHub: the stand-in answers as GitHub does when the person clicks Cancel.
    await page.goto(`/w/${slug}/repos`);
    await page.getByTestId("connect-github").click();
    await expect(page).toHaveURL(/github=denied$/);
    await expect(page.getByTestId("github-notice")).toContainText("GitHub did not authorize the connection.");

    // Signed in, but the app is on no repository they administer.
    await githubAccount(admin, []);
    await signInToGitHub(context, admin);
    await page.getByTestId("connect-github").click();
    await expect(page).toHaveURL(/github=none$/);
    await expect(page.getByTestId("github-none").getByRole("link")).toHaveAttribute(
      "href",
      /\/apps\/buildswipe-e2e\/installations\/new$/,
    );
    await expect(page.getByTestId("repo-choice")).toHaveCount(0);
  });

  test("a forged return address connects nothing", async ({ page, context, request, baseURL }) => {
    const admin = person("cto");
    const victim = person("victim");
    const slug = await createWorkspaceByApi(request, admin, "Forger");
    const account = await githubAccount(victim, [{ name: "secret-plans" }]);
    await signIn(context, admin, baseURL!);
    // What GitHub's documentation warns about: an installation id typed into the address.
    await page.goto(`/api/github/callback?installation_id=${account.installationId}&setup_action=install&code=${"a".repeat(20)}`);
    await page.goto(`/w/${slug}/repos`);
    await expect(page.getByTestId("repos-empty")).toBeVisible();
    await expect(page.getByTestId("repo-choice")).toHaveCount(0);
  });

  test("a repository belongs to one workspace, and disconnecting frees it", async ({ browser, page, context, request, baseURL }) => {
    const alice = person("alice");
    const bob = person("bob");
    const acme = await createWorkspaceByApi(request, alice, "Acme");
    const globex = await createWorkspaceByApi(request, bob, "Globex");
    const account = await githubAccount(alice, [{ name: "shared", admins: [alice.handle, bob.handle] }]);
    await github("addAccount", { login: bob.handle, repos: [] });
    await signIn(context, alice, baseURL!);
    await signInToGitHub(context, alice);
    const repoId = await connectRepo(page, acme, `${alice.handle}/shared`);

    // Bob administers the same repository on GitHub, but it is taken. He is not told by whom.
    const bobPage = await sessionFor(browser, bob, baseURL!);
    await signInToGitHub(bobPage.context(), bob);
    await bobPage.goto(`/w/${globex}/repos`);
    await bobPage.getByTestId("connect-github").click();
    await expect(bobPage.getByTestId("repo-choice")).toContainText("In another workspace");
    await expect(bobPage.getByTestId("repo-choice")).not.toContainText("Acme");
    await expect(bobPage.getByTestId("repo-connect")).toHaveCount(0);

    // Alice disconnects.
    await page.getByTestId("disconnect-open").click();
    await page.getByTestId("disconnect-confirm").click();
    await expect(page).toHaveURL(new RegExp(`/w/${acme}/repos$`));
    await expect(page.getByTestId("repo")).toHaveCount(0);
    expect((await request.get(`/api/w/${acme}/repos/${repoId}`, as(alice))).status()).toBe(404);

    await bobPage.reload();
    await bobPage.getByTestId("repo-connect").click();
    await expect(bobPage).toHaveURL(/\/repos\/[0-9a-f-]{36}$/);
    await bobPage.context().close();
    expect(account.installationId).toBeGreaterThan(0);
  });

  test("uninstalling the app on GitHub disconnects its repositories", async ({ page, context, request, baseURL }) => {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, "Leaving");
    const account = await githubAccount(admin, [{ name: "site" }]);
    await signIn(context, admin, baseURL!);
    await signInToGitHub(context, admin);
    await connectRepo(page, slug, `${admin.handle}/site`);

    await github("uninstall", account.installationId);
    const told = await deliver(request, "installation", { action: "deleted", installation: { id: account.installationId } });
    expect(await told.json()).toEqual({ result: "handled" });
    await page.goto(`/w/${slug}/repos`);
    // Gone from the workspace, and gone from the list it could be picked from.
    await expect(page.getByTestId("repos-empty")).toBeVisible();
    await expect(page.getByTestId("repo-choice")).toHaveCount(0);
  });
});

test.describe("Connect Claude (PROMPT_MVP §5.1)", () => {
  /** A workspace whose repository is ready for the agent, and a Requester in it. */
  async function readyRepo(
    { page, context, request, baseURL }: { page: Page; context: BrowserContext; request: APIRequestContext; baseURL: string },
    name: string,
  ) {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, name);
    await githubAccount(admin, [{ name: "crm" }]);
    await signIn(context, admin, baseURL);
    await signInToGitHub(context, admin);
    const fullName = `${admin.handle}/crm`;
    const repoId = await connectRepo(page, slug, fullName);
    await installWorkflows(request, admin, slug, repoId, fullName);
    const requester = person("sara");
    await acceptByApi(request, requester, await inviteByApi(request, admin, slug, requester.email, "requester"));
    return { admin, requester, slug, repoId, fullName };
  }

  test("a Requester names their secret, runs the test and sees green; the Admin's checklist follows", async ({
    browser,
    page,
    context,
    request,
    baseURL,
  }) => {
    const { requester, slug, repoId, fullName } = await readyRepo({ page, context, request, baseURL: baseURL! }, "Acme");
    const sara = await sessionFor(browser, requester, baseURL!);

    // One repository: the guide opens directly.
    await sara.goto(`/w/${slug}/claude`);
    await expect(sara).toHaveURL(new RegExp(`/w/${slug}/claude/${repoId}$`));
    await expect(sara.getByText("BuildSwipe never sees it and has no field for it.")).toBeVisible();
    await expect(sara.getByText("claude setup-token")).toBeVisible();
    await expect(sara.getByTestId("open-secrets")).toHaveAttribute("href", `https://github.com/${fullName}/settings/secrets/actions`);
    // The only field on the page takes a NAME. No password box, no place for a token.
    await expect(sara.locator("input, textarea")).toHaveCount(1);
    await expect(sara.locator('input[type="password"]')).toHaveCount(0);
    await expect(sara.getByTestId("secret-name")).toHaveValue("CLAUDE_TOKEN_SARA");
    await expect(sara.getByTestId("run-claude-test")).toBeDisabled();

    await sara.getByTestId("secret-name").fill("claude_token_sara_2");
    await sara.getByTestId("save-secret-name").click();
    await expect(sara.getByTestId("secret-name")).toHaveValue("CLAUDE_TOKEN_SARA_2");
    await expect(sara.getByText("Saved", { exact: true })).toBeVisible();
    await expect(sara.getByTestId("claude-status")).toHaveAttribute("data-status", "untested");

    // On GitHub, Sara saved her token under that name. Our app never saw it.
    await github("setSecret", fullName, "CLAUDE_TOKEN_SARA_2");
    await sara.getByTestId("run-claude-test").click();
    await expect(sara.getByTestId("claude-status")).toHaveAttribute("data-status", "testing");
    await expect(sara.getByTestId("run-claude-test")).toBeDisabled();

    const run = await github<{ inputs: Record<string, string> }>("latestRun", fullName);
    // What we sent to GitHub: a name and a reference. Never a value.
    expect(run.inputs).toMatchObject({ mode: "test", credential_mode: "subscription", claude_secret: "CLAUDE_TOKEN_SARA_2" });
    expect(Object.keys(run.inputs).sort()).toEqual(["claude_secret", "credential_mode", "mode", "ref"]);

    await finishLatestRun(request, fullName);
    await expect(sara.getByTestId("claude-status")).toHaveAttribute("data-status", "ok", { timeout: 15_000 });
    await expect(sara.getByText("Claude answered. You are connected.")).toBeVisible();
    await sara.context().close();

    // The Admin's checklist: the Claude line is green, and says who.
    await page.reload();
    await expect(page.getByTestId("check-claude")).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("claude-member").filter({ hasText: "Sara" })).toContainText("Working");
    await expect(page.getByTestId("claude-member").filter({ hasText: "Cto" })).toContainText("Not connected");
  });

  test("a missing secret, then an expired token, each fail with their own explanation", async ({ browser, page, context, request, baseURL }) => {
    const { requester, slug, repoId, fullName } = await readyRepo({ page, context, request, baseURL: baseURL! }, "Redco");
    const sara = await sessionFor(browser, requester, baseURL!);
    await sara.goto(`/w/${slug}/claude/${repoId}`);
    await sara.getByTestId("save-secret-name").click();
    await expect(sara.getByTestId("claude-status")).toHaveAttribute("data-status", "untested");

    // Nothing saved on GitHub under that name.
    await sara.getByTestId("run-claude-test").click();
    await expect(sara.getByTestId("claude-status")).toHaveAttribute("data-status", "testing");
    await finishLatestRun(request, fullName);
    await expect(sara.getByTestId("claude-failure")).toHaveAttribute("data-failure", "secretMissing", { timeout: 15_000 });
    await expect(sara.getByText("This repository has no secret with that name.")).toBeVisible();

    // The secret exists, but Claude refuses the token in it.
    await github("setSecret", fullName, "CLAUDE_TOKEN_SARA", { valid: false });
    await sara.getByTestId("run-claude-test").click();
    await expect(sara.getByTestId("claude-status")).toHaveAttribute("data-status", "testing");
    await finishLatestRun(request, fullName);
    await expect(sara.getByTestId("claude-failure")).toHaveAttribute("data-failure", "claudeRejected", { timeout: 15_000 });
    await expect(sara.getByText("Claude refused the token. It may have expired")).toBeVisible();
    await sara.context().close();
  });

  test("before the workflow files are merged, the test says so instead of hanging", async ({ page, context, request, baseURL }) => {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, "Early");
    await githubAccount(admin, [{ name: "crm" }]);
    await signIn(context, admin, baseURL!);
    await signInToGitHub(context, admin);
    const repoId = await connectRepo(page, slug, `${admin.handle}/crm`);
    await page.goto(`/w/${slug}/claude/${repoId}`);
    await page.getByTestId("save-secret-name").click();
    await expect(page.getByTestId("claude-status")).toHaveAttribute("data-status", "untested");
    await page.getByTestId("run-claude-test").click();
    await expect(page.getByTestId("claude-failure")).toHaveAttribute("data-failure", "workflowMissing");
  });

  test("the secret-name field refuses the token itself, a foreign secret name, and a colleague's name", async ({
    browser,
    page,
    context,
    request,
    baseURL,
  }) => {
    const { admin, requester, slug, repoId } = await readyRepo({ page, context, request, baseURL: baseURL! }, "Strict");
    const sara = await sessionFor(browser, requester, baseURL!);
    await sara.goto(`/w/${slug}/claude/${repoId}`);

    // Pasting the token where the name goes: refused, and not stored.
    await sara.getByTestId("secret-name").fill(`sk-ant-oat01-${"Ab3_".repeat(11)}`);
    await sara.getByTestId("save-secret-name").click();
    await expect(sara.getByText("This looks like the token itself. Paste it on GitHub, never here.")).toBeVisible();

    // Another secret of the repository cannot be pointed at.
    await sara.getByTestId("secret-name").fill("DATABASE_PASSWORD");
    await sara.getByTestId("save-secret-name").click();
    await expect(sara.getByText("Use a name like CLAUDE_TOKEN_SARA")).toBeVisible();
    await expect(sara.getByTestId("claude-status")).toHaveAttribute("data-status", "none");

    // Nor a colleague's subscription.
    const taken = await request.put(`/api/w/${slug}/repos/${repoId}/claude`, { data: { secretName: "CLAUDE_TOKEN_CTO" }, ...as(admin) });
    expect(taken.status()).toBe(200);
    await sara.getByTestId("secret-name").fill("CLAUDE_TOKEN_CTO");
    await sara.getByTestId("save-secret-name").click();
    await expect(sara.getByText("A colleague already uses this secret name.")).toBeVisible();
    await sara.context().close();
  });
});

test.describe("GitHub data stays inside its workspace, and roles are enforced", () => {
  test("another company cannot see or touch a repository, its checklist or its Claude links", async ({
    browser,
    page,
    context,
    request,
    baseURL,
  }) => {
    const alice = person("alice");
    const bob = person("bob");
    const acme = await createWorkspaceByApi(request, alice, "Acme");
    const globex = await createWorkspaceByApi(request, bob, "Globex");
    await githubAccount(alice, [{ name: "crm" }]);
    await signIn(context, alice, baseURL!);
    await signInToGitHub(context, alice);
    const repoId = await connectRepo(page, acme, `${alice.handle}/crm`);

    const attempts = [acme, globex].flatMap((slug) => [
      request.get(`/api/w/${slug}/repos/${repoId}`, as(bob)),
      request.delete(`/api/w/${slug}/repos/${repoId}`, as(bob)),
      request.post(`/api/w/${slug}/repos/${repoId}/setup`, as(bob)),
      request.get(`/api/w/${slug}/repos/${repoId}/claude`, as(bob)),
      request.put(`/api/w/${slug}/repos/${repoId}/claude`, { data: { secretName: "CLAUDE_TOKEN_BOB" }, ...as(bob) }),
      request.post(`/api/w/${slug}/repos/${repoId}/claude/test`, as(bob)),
    ]);
    attempts.push(request.post(`/api/w/${acme}/github/connect`, as(bob)));
    for (const response of await Promise.all(attempts)) {
      expect(response.status(), response.url()).toBe(404);
      expect(await response.json()).toEqual({ error: "notFound" });
    }

    const bobPage = await sessionFor(browser, bob, baseURL!);
    for (const path of [`/w/${acme}/repos`, `/w/${acme}/repos/${repoId}`, `/w/${acme}/claude/${repoId}`, `/w/${globex}/repos/${repoId}`, `/w/${globex}/claude/${repoId}`]) {
      await bobPage.goto(path);
      await expect(bobPage.getByTestId("not-found"), path).toBeVisible();
      await expect(bobPage.getByText("crm")).toHaveCount(0);
    }
    await bobPage.goto(`/w/${globex}/repos`);
    await expect(bobPage.getByTestId("repos-empty")).toBeVisible();
    await bobPage.context().close();

    // Nothing moved at Acme, and no pull request was opened in its repository.
    await page.reload();
    await expect(page.getByTestId("check-workflows")).toHaveAttribute("data-state", "todo");
  });

  test("only an Admin connects and configures; only people who create requests connect Claude", async ({ page, context, request, baseURL }) => {
    const admin = person("cto");
    const slug = await createWorkspaceByApi(request, admin, "Roles");
    await githubAccount(admin, [{ name: "crm" }]);
    await signIn(context, admin, baseURL!);
    await signInToGitHub(context, admin);
    const repoId = await connectRepo(page, slug, `${admin.handle}/crm`);

    const validator = person("validator");
    const requester = person("requester");
    await acceptByApi(request, validator, await inviteByApi(request, admin, slug, validator.email, "validator"));
    await acceptByApi(request, requester, await inviteByApi(request, admin, slug, requester.email, "requester"));

    for (const member of [validator, requester]) {
      const refused = await Promise.all([
        request.post(`/api/w/${slug}/github/connect`, as(member)),
        request.get(`/api/w/${slug}/repos/${repoId}`, as(member)),
        request.delete(`/api/w/${slug}/repos/${repoId}`, as(member)),
        request.post(`/api/w/${slug}/repos/${repoId}/setup`, as(member)),
        request.post(`/api/w/${slug}/repos`, { data: { grantId: "00000000-0000-4000-8000-000000000000" }, ...as(member) }),
      ]);
      for (const response of refused) expect(response.status(), response.url()).toBe(403);
    }
    // A Validator never runs the agent, so has no Claude link.
    const asValidator = await Promise.all([
      request.get(`/api/w/${slug}/repos/${repoId}/claude`, as(validator)),
      request.put(`/api/w/${slug}/repos/${repoId}/claude`, { data: { secretName: "CLAUDE_TOKEN_V" }, ...as(validator) }),
      request.post(`/api/w/${slug}/repos/${repoId}/claude/test`, as(validator)),
    ]);
    for (const response of asValidator) expect(response.status(), response.url()).toBe(403);
    // A Requester does.
    const saved = await request.put(`/api/w/${slug}/repos/${repoId}/claude`, { data: { secretName: "CLAUDE_TOKEN_R" }, ...as(requester) });
    expect(saved.status()).toBe(200);

    // The repository was not disconnected by any of this.
    await page.reload();
    await expect(page.getByTestId("check-app")).toHaveAttribute("data-state", "done");
  });
});

test.describe("GitHub webhooks (PROMPT_MVP §7, §6.8)", () => {
  const payload = { action: "deleted", installation: { id: 1 } };

  test("an unsigned or wrongly signed delivery is refused", async ({ request }) => {
    expect((await deliver(request, "installation", payload, { signature: null })).status()).toBe(401);
    expect((await deliver(request, "installation", payload, { signature: `sha256=${"0".repeat(64)}` })).status()).toBe(401);
    expect((await deliver(request, "installation", payload, { signature: "sha1=abc" })).status()).toBe(401);
  });

  test("the same delivery received twice is applied once; unknown events are ignored", async ({ request }) => {
    const id = `e2e-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    expect(await (await deliver(request, "installation", payload, { id })).json()).toEqual({ result: "handled" });
    expect(await (await deliver(request, "installation", payload, { id })).json()).toEqual({ result: "duplicate" });
    expect(await (await deliver(request, "star", { action: "created" })).json()).toEqual({ result: "ignored" });
  });

  test("a finished run that is not ours changes nothing", async ({ request }) => {
    const told = await deliver(request, "workflow_run", {
      action: "completed",
      workflow_run: { id: 123456789, display_title: "CI", status: "completed", conclusion: "success" },
      repository: { id: 987654321 },
    });
    expect(await told.json()).toEqual({ result: "ignored" });
  });
});
