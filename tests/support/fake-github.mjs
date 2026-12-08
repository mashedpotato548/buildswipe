// A stand-in for GitHub, used by the unit tests (in process) and by the
// end-to-end tests (over HTTP, see tests/e2e/support/github-server.mjs).
// It models only what BuildSwipe calls, including which permission each call
// needs, so a token asked with too few permissions fails here as it would on
// GitHub. It is a model written from the documentation, not GitHub itself.
import { createHash, createVerify, randomBytes } from "node:crypto";

const json = (status, body) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const sha = (text) => createHash("sha1").update(text).digest("hex");
const id = () => 100000 + Math.floor(Math.random() * 9e8);

/**
 * @typedef {{ name: string, admins?: string[], readers?: string[], isPrivate?: boolean,
 *   protectedBranch?: boolean, secrets?: Array<string | { name: string, valid: boolean }> }} RepoSpec
 */

export class FakeGitHub {
  /** @param {{ clientId: string, clientSecret: string, publicKey?: string, slug: string }} app */
  constructor(app) {
    this.app = app;
    this.users = new Map(); // login -> { login, token }
    this.codes = new Map(); // code -> login
    this.installations = new Map(); // id -> { id, account, suspended, repos: Set<repoId> }
    this.repos = new Map(); // "owner/name" -> repo
    this.tokens = new Map(); // installation token -> { installationId, repoIds, permissions }
    this.runs = new Map(); // run id -> run
    this.calls = []; // "METHOD /path" of every API call, for assertions
    this.manifests = new Map(); // one-time code -> manifest posted by a deployer
  }

  // ---- scenario building -------------------------------------------------

  /**
   * A GitHub account with our App installed on some repositories.
   * @param {{ login: string, repos?: RepoSpec[] }} account
   */
  addAccount({ login, repos = [] }) {
    const user = { login, token: `ghu_${randomBytes(12).toString("hex")}` };
    this.users.set(login, user);
    const installation = { id: id(), account: login, suspended: false, repos: new Set() };
    this.installations.set(installation.id, installation);
    for (const spec of repos) this.addRepo(installation.id, { owner: login, ...spec });
    return { login, installationId: installation.id };
  }

  /**
   * `admins` and `readers` are logins. A repository starts with one commit
   * on its default branch.
   * @param {number} installationId
   * @param {RepoSpec & { owner: string }} spec
   */
  addRepo(installationId, { owner, name, admins, readers = [], isPrivate = true, protectedBranch = false, secrets = [] }) {
    const repo = {
      id: id(),
      installationId,
      owner,
      name,
      defaultBranch: "main",
      isPrivate,
      protectedBranch,
      admins: new Set(admins ?? [owner]),
      readers: new Set(readers),
      branches: new Map([["main", { sha: sha(`${owner}/${name}`), files: new Map() }]]),
      commits: new Map([[sha(`${owner}/${name}`), { parent: null, files: new Map() }]]),
      pulls: [],
      // What the repository's own CI reported on a commit: sha -> { runs, statuses }.
      checks: new Map(),
      // Names of Actions secrets, and which of them hold a credential Claude accepts.
      secrets: new Set(secrets.map((secret) => (typeof secret === "string" ? secret : secret.name))),
      badSecrets: new Set(secrets.filter((secret) => typeof secret !== "string" && secret.valid === false).map((s) => s.name)),
    };
    this.repos.set(`${owner}/${name}`, repo);
    this.installations.get(installationId).repos.add(repo.id);
    return repo;
  }

  repo(fullName) {
    const repo = this.repos.get(fullName);
    if (!repo) throw new Error(`fake GitHub: no repository ${fullName}`);
    return repo;
  }

  /**
   * The pull requests of a repository, as plain data.
   * @param {string} fullName
   * @returns {Array<{ number: number, head: string, base: string, title: string, body: string, draft: boolean, state: string, merged: boolean, htmlUrl: string }>}
   */
  pulls(fullName) {
    return this.repo(fullName).pulls.map((pull) => ({ ...pull }));
  }

  /** A person with access to the repository merges an open pull request. */
  mergePull(fullName, number) {
    const repo = this.repo(fullName);
    const pull = repo.pulls.find((candidate) => candidate.number === number && candidate.state === "open");
    if (!pull) throw new Error("fake GitHub: no such open pull request");
    this.#merge(repo, pull);
    return { repositoryId: repo.id, number };
  }

  #merge(repo, pull) {
    const head = repo.branches.get(pull.head);
    const base = repo.branches.get(pull.base);
    pull.headSha = head.sha;
    for (const [path, file] of head.files) base.files.set(path, file);
    base.sha = this.#commit(repo, base.sha, base.files, `merge:${head.sha}`);
    pull.state = "closed";
    pull.merged = true;
  }

  /** A person with access to the repository closes a pull request without merging it. */
  closePull(fullName, number) {
    const repo = this.repo(fullName);
    const pull = repo.pulls.find((candidate) => candidate.number === number && candidate.state === "open");
    if (!pull) throw new Error("fake GitHub: no such open pull request");
    pull.state = "closed";
    return { repositoryId: repo.id, number };
  }

  /** What GitHub sends when a pull request is closed (merged or not). */
  pullClosedPayload(fullName, number) {
    const repo = this.repo(fullName);
    const pull = repo.pulls.find((candidate) => candidate.number === number);
    return {
      action: "closed",
      number,
      pull_request: { number, state: pull.state, merged: pull.merged === true, title: pull.title, body: pull.body },
      repository: { id: repo.id, full_name: fullName },
      installation: { id: repo.installationId },
    };
  }

  /**
   * What the repository's own CI says about the commit at the head of a pull
   * request. `runs`: [{ name, status, conclusion, app }]; `statuses`: { state, total }.
   * Returns the webhook GitHub would send when a check suite completes.
   * @param {string} fullName
   * @param {number} number
   * @param {{ runs?: { name: string, status?: string, conclusion?: string, app?: string }[], statuses?: { state: string, total: number } }} [reported]
   */
  setChecks(fullName, number, { runs = [], statuses = { state: "pending", total: 0 } } = {}) {
    const repo = this.repo(fullName);
    const pull = repo.pulls.find((candidate) => candidate.number === number);
    if (!pull) throw new Error("fake GitHub: no such pull request");
    const head = repo.branches.get(pull.head)?.sha ?? pull.headSha;
    repo.checks.set(head, { runs, statuses });
    return {
      action: "completed",
      check_suite: { head_sha: head, status: "completed", conclusion: runs.some((run) => run.conclusion === "failure") ? "failure" : "success" },
      repository: { id: repo.id, full_name: fullName },
      installation: { id: repo.installationId },
    };
  }

  /**
   * `conflict`: the branch no longer merges cleanly. `refuse`: a rule of the repository forbids the merge. `computing`: GitHub has not worked out mergeability yet.
   * @param {string} fullName
   * @param {number} number
   * @param {{ conflict?: boolean, refuse?: boolean, computing?: boolean, draft?: boolean }} [state]
   */
  setPullState(fullName, number, { conflict, refuse, computing, draft } = {}) {
    const pull = this.repo(fullName).pulls.find((candidate) => candidate.number === number);
    if (!pull) throw new Error("fake GitHub: no such pull request");
    if (conflict !== undefined) pull.conflict = conflict;
    if (refuse !== undefined) pull.refuse = refuse;
    if (computing !== undefined) pull.computing = computing;
    if (draft !== undefined) pull.draft = draft;
  }

  /** What changed between two branches, as a pull request shows it. */
  #changes(repo, base, head) {
    let mergeBase = head.sha;
    while (mergeBase && !this.#isAncestor(repo, mergeBase, base.sha)) mergeBase = repo.commits.get(mergeBase)?.parent ?? null;
    const before = repo.commits.get(mergeBase)?.files ?? new Map();
    const lines = (text) => (text === "" ? [] : String(text).split("\n"));
    const files = [];
    const entry = (path, status, oldText, newText) => {
      const was = lines(oldText);
      const now = lines(newText);
      const added = now.filter((line) => !was.includes(line));
      const removed = was.filter((line) => !now.includes(line));
      files.push({
        filename: path,
        status,
        additions: added.length,
        deletions: removed.length,
        changes: added.length + removed.length,
        patch: [`@@ -1,${was.length} +1,${now.length} @@`, ...removed.map((line) => `-${line}`), ...added.map((line) => `+${line}`)].join("\n"),
      });
    };
    for (const [path, file] of head.files) {
      const old = before.get(path);
      if (!old) entry(path, "added", "", file.text);
      else if (old.sha !== file.sha) entry(path, "modified", old.text, file.text);
    }
    for (const [path, old] of before) if (!head.files.has(path)) entry(path, "removed", old.text, "");
    return { files, mergeBase };
  }

  /** @param {string} fullName @param {string} name @param {{ valid?: boolean }} [options] */
  setSecret(fullName, name, { valid = true } = {}) {
    const repo = this.repo(fullName);
    repo.secrets.add(name);
    if (valid) repo.badSecrets.delete(name);
    else repo.badSecrets.add(name);
  }

  /**
   * `git push --force` by a job of our workflow, with the job's own GitHub
   * Actions token (`permissions: contents: write`): it can write any branch
   * that is not protected, GitHub refuses a change to a workflow file, and no
   * workflow starts because of it. `files`: path -> text, or null to delete.
   * `from`: the branch the job had checked out.
   */
  actionsPush(fullName, branchName, files, from) {
    const repo = this.repo(fullName);
    if (Object.keys(files).some((path) => path.startsWith(".github/workflows/"))) {
      throw new Error("fake GitHub: push refused (the Actions token cannot change workflow files)");
    }
    if (repo.protectedBranch && branchName === repo.defaultBranch) throw new Error("fake GitHub: push refused (protected branch)");
    const base = repo.branches.get(from ?? repo.defaultBranch);
    if (!base) throw new Error(`fake GitHub: no branch ${from}`);
    const branch = { sha: base.sha, files: new Map(base.files) };
    for (const [path, text] of Object.entries(files)) {
      if (text === null) branch.files.delete(path);
      else branch.files.set(path, { text, sha: sha(text) });
    }
    branch.sha = this.#commit(repo, base.sha, branch.files, JSON.stringify(files));
    repo.branches.set(branchName, branch);
    return { sha: branch.sha };
  }

  /** Records a commit, so that branches can be compared and moved like on GitHub. */
  #commit(repo, parent, files, salt) {
    const commit = sha(`${parent}:${salt}:${repo.commits.size}`);
    repo.commits.set(commit, { parent, files: new Map(files) });
    return commit;
  }

  #isAncestor(repo, ancestor, commit) {
    for (let at = commit; at; at = repo.commits.get(at)?.parent ?? null) if (at === ancestor) return true;
    return false;
  }

  uninstall(installationId) {
    this.installations.delete(installationId);
  }

  /**
   * Lets the queued run play out, as GitHub Actions would with our workflow file.
   * `failAt`: the name of the step of a build that fails.
   * @param {number} runId
   * @param {{ agentOk?: boolean, exchangeOk?: boolean, failAt?: string | null }} [options]
   */
  finishRun(runId, { agentOk = true, exchangeOk = true, failAt = null } = {}) {
    const run = this.runs.get(runId);
    if (!run) throw new Error("fake GitHub: no such run");
    const repo = [...this.repos.values()].find((candidate) => candidate.id === run.repositoryId);
    const { mode, credential_mode: credentialMode, claude_secret: secret } = run.inputs;
    const steps = [];
    const step = (name, ok) => {
      steps.push({ name, number: steps.length + 1, status: "completed", conclusion: ok ? "success" : "failure" });
      return ok;
    };
    let ok = true;
    if (mode === "test") {
      const name = credentialMode === "api_key" ? "ANTHROPIC_API_KEY" : secret;
      ok =
        step("Check the secret name", credentialMode === "api_key" || /^CLAUDE_TOKEN_/.test(secret)) &&
        step("Check the secret exists", repo.secrets.has(name)) &&
        step("Run actions/checkout@v6", true) &&
        step("Ask Claude to answer", !repo.badSecrets.has(name));
    }
    if (mode === "preview-config") {
      // The stand-in does not call BuildSwipe: the test posts the agent's answer itself, with run.inputs.run_token.
      const name = credentialMode === "api_key" ? "ANTHROPIC_API_KEY" : secret;
      ok =
        step("Hide the run token", true) &&
        step("Check the secret name", credentialMode === "api_key" || /^CLAUDE_TOKEN_/.test(secret)) &&
        step("Check the secret exists", repo.secrets.has(name)) &&
        step("Run actions/checkout@v6", true) &&
        step("Fetch the task from BuildSwipe", exchangeOk) &&
        step("Analyse the repository", agentOk && !repo.badSecrets.has(name)) &&
        step("Send the configuration to BuildSwipe", exchangeOk);
    }
    let jobs = null;
    if (mode === "build") {
      // The stand-in does not run the agent or call BuildSwipe: the test plays the two jobs itself
      // (task, check, push, "pushed", ticks) with run.inputs.run_token, then says here how the run ended.
      const name = credentialMode === "api_key" ? "ANTHROPIC_API_KEY" : secret;
      const at = (stepName) => stepName !== failAt;
      const built =
        step("Hide the run token", true) &&
        step("Check the secret name", credentialMode === "api_key" || /^CLAUDE_TOKEN_/.test(secret)) &&
        step("Check the secret exists", repo.secrets.has(name)) &&
        step("Fetch the task from BuildSwipe", exchangeOk && at("Fetch the task from BuildSwipe")) &&
        step("Run actions/checkout@v6", true) &&
        step("Give the task to the agent", true) &&
        step("Write the code", agentOk && !repo.badSecrets.has(name) && at("Write the code")) &&
        step("Collect the changes", at("Collect the changes"));
      const buildSteps = steps.splice(0);
      const published =
        built &&
        step("Hide the run token", true) &&
        step("Fetch the task from BuildSwipe", true) &&
        step("Apply the changes", at("Apply the changes")) &&
        step("Check the changes with BuildSwipe", at("Check the changes with BuildSwipe")) &&
        step("Push the branch", at("Push the branch")) &&
        step("Tell BuildSwipe", at("Tell BuildSwipe")) &&
        step("Wait for the preview", true);
      ok = built && published;
      const conclusion = (passed) => (passed ? "success" : "failure");
      jobs = [
        { id: id(), name: "Coding agent", status: "completed", conclusion: conclusion(built), steps: buildSteps },
        { id: id(), name: "Publish the branch", status: "completed", conclusion: built ? conclusion(published) : "skipped", steps },
      ];
    }
    if (run.file === "buildswipe-qa.yml") {
      // The stand-in does not test anything: the test plays the job itself (context, start, uploads,
      // result) with run.inputs.run_token, then says here how the run ended.
      const name = credentialMode === "api_key" ? "ANTHROPIC_API_KEY" : secret;
      const at = (stepName) => stepName !== failAt;
      ok =
        step("Hide the run token", true) &&
        step("Check the secret name", credentialMode === "api_key" || /^CLAUDE_TOKEN_/.test(secret)) &&
        step("Check the secret exists", repo.secrets.has(name)) &&
        step("Fetch the task from BuildSwipe", exchangeOk && at("Fetch the task from BuildSwipe")) &&
        step("Run actions/checkout@v6", true) &&
        step("Install the browser", at("Install the browser")) &&
        step("Open the preview", at("Open the preview")) &&
        step("Test the criteria", agentOk && !repo.badSecrets.has(name) && at("Test the criteria")) &&
        step("Send the recordings to BuildSwipe", at("Send the recordings to BuildSwipe"));
      jobs = [{ id: id(), name: "Filmed QA", status: "completed", conclusion: ok ? "success" : "failure", steps }];
    }
    run.status = "completed";
    run.conclusion = ok ? "success" : "failure";
    const jobName = mode === "preview-config" ? "Preview configuration" : "Claude connection test";
    run.jobs = jobs ?? [{ id: id(), name: jobName, status: "completed", conclusion: run.conclusion, steps }];
    return {
      action: "completed",
      workflow_run: {
        id: run.id,
        name: "BuildSwipe build",
        display_title: run.displayTitle,
        status: run.status,
        conclusion: run.conclusion,
        event: "workflow_dispatch",
        html_url: run.htmlUrl,
      },
      repository: { id: repo.id, full_name: `${repo.owner}/${repo.name}` },
      installation: { id: repo.installationId },
    };
  }

  latestRun(fullName) {
    const repo = this.repo(fullName);
    return [...this.runs.values()].filter((run) => run.repositoryId === repo.id).at(-1) ?? null;
  }

  // ---- HTTP surface --------------------------------------------------------

  /** @param {Request} request */
  async handle(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    this.calls.push(`${method} ${path}`);

    if (method === "GET" && path === "/login/oauth/authorize") return this.#authorize(request, url);
    if (method === "POST" && path === "/login/oauth/access_token") return this.#exchange(request);
    if (method === "GET" && path === `/apps/${this.app.slug}/installations/new`) {
      return new Response("<h1>Install the App (fake GitHub)</h1>", { headers: { "content-type": "text/html" } });
    }

    // App Manifest flow: the deployer's browser posts the manifest, GitHub sends it back with a code.
    if (method === "POST" && path === "/settings/apps/new") {
      const manifest = JSON.parse(new URLSearchParams(await request.text()).get("manifest") ?? "null");
      if (!manifest?.redirect_url) return json(422, { message: "Invalid manifest" });
      const code = randomBytes(12).toString("hex");
      this.manifests.set(code, manifest);
      const back = new URL(manifest.redirect_url);
      back.searchParams.set("code", code);
      const state = url.searchParams.get("state");
      if (state) back.searchParams.set("state", state);
      return new Response(null, { status: 302, headers: { location: back.toString() } });
    }
    const conversion = /^\/app-manifests\/([^/]+)\/conversions$/.exec(path);
    if (conversion && method === "POST") {
      const manifest = this.manifests.get(conversion[1]);
      this.manifests.delete(conversion[1]); // one use only
      if (!manifest) return json(404, { message: "Not Found" });
      return json(201, {
        id: 987654,
        slug: "buildswipe-created",
        name: manifest.name,
        client_id: "Iv23liCREATED",
        client_secret: "created-client-secret",
        webhook_secret: "created-webhook-secret",
        pem: "-----BEGIN RSA PRIVATE KEY-----\nFAKEKEYLINE1\nFAKEKEYLINE2\n-----END RSA PRIVATE KEY-----\n",
        permissions: manifest.default_permissions,
        events: manifest.default_events,
      });
    }

    const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    const body = method === "GET" ? null : await request.json().catch(() => null);

    if (path === "/user/installations" || path.startsWith("/user/installations/")) {
      const user = [...this.users.values()].find((candidate) => candidate.token === bearer);
      if (!user) return json(401, { message: "Bad credentials" });
      return this.#userRoutes(user, path);
    }

    let match = /^\/app\/installations\/(\d+)\/access_tokens$/.exec(path);
    if (match && method === "POST") return this.#installationToken(bearer, Number(match[1]), body ?? {});

    // The one GraphQL call we make: take a pull request out of draft.
    if (path === "/graphql" && method === "POST") {
      const grant = this.tokens.get(bearer);
      if (!grant) return json(401, { message: "Bad credentials" });
      const refused = (message) => json(200, { data: { markPullRequestReadyForReview: null }, errors: [{ message }] });
      if (!/markPullRequestReadyForReview/.test(String(body?.query ?? ""))) return refused("Unknown mutation");
      for (const repo of this.repos.values()) {
        const pull = repo.pulls.find((candidate) => candidate.nodeId === body?.variables?.id);
        if (!pull) continue;
        if (!grant.repoIds.includes(repo.id) || grant.permissions.pull_requests !== "write") return refused("Resource not accessible by integration");
        pull.draft = false;
        return json(200, { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } });
      }
      return refused("Could not resolve to a node");
    }

    match = /^\/repos\/([^/]+)\/([^/]+)\/(.+)$/.exec(path);
    if (match) {
      const repo = this.repos.get(`${decodeURIComponent(match[1])}/${decodeURIComponent(match[2])}`);
      const grant = this.tokens.get(bearer);
      if (!grant) return json(401, { message: "Bad credentials" });
      if (!repo || !grant.repoIds.includes(repo.id) || !this.installations.has(grant.installationId)) {
        return json(404, { message: "Not Found" });
      }
      return this.#repoRoutes(repo, grant, method, match[3], url, body ?? {});
    }
    return json(404, { message: "Not Found" });
  }

  #authorize(request, url) {
    // The "signed-in GitHub user" is a cookie the test puts in its own browser.
    const login = /(?:^|;\s*)gh_user=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
    const redirect = new URL(url.searchParams.get("redirect_uri"));
    if (url.searchParams.get("client_id") !== this.app.clientId) return json(404, { message: "Not Found" });
    const state = url.searchParams.get("state");
    if (state) redirect.searchParams.set("state", state);
    if (!login || !this.users.has(login)) {
      redirect.searchParams.set("error", "access_denied");
    } else {
      const code = randomBytes(10).toString("hex");
      this.codes.set(code, login);
      redirect.searchParams.set("code", code);
    }
    return new Response(null, { status: 302, headers: { location: redirect.toString() } });
  }

  async #exchange(request) {
    const form = new URLSearchParams(await request.text());
    const login = this.codes.get(form.get("code"));
    this.codes.delete(form.get("code")); // one use only
    if (form.get("client_id") !== this.app.clientId || form.get("client_secret") !== this.app.clientSecret || !login) {
      return json(200, { error: "bad_verification_code" });
    }
    return json(200, { access_token: this.users.get(login).token, token_type: "bearer", scope: "" });
  }

  #visible(user, repo) {
    return repo.admins.has(user.login) || repo.readers.has(user.login);
  }

  #userRoutes(user, path) {
    const repoList = (installation) =>
      [...this.repos.values()].filter((repo) => installation.repos.has(repo.id) && this.#visible(user, repo));
    if (path === "/user/installations") {
      const installations = [...this.installations.values()]
        .filter((installation) => repoList(installation).length > 0)
        .map((installation) => ({
          id: installation.id,
          account: { login: installation.account },
          suspended_at: installation.suspended ? "2026-01-01T00:00:00Z" : null,
        }));
      return json(200, { total_count: installations.length, installations });
    }
    const match = /^\/user\/installations\/(\d+)\/repositories$/.exec(path);
    const installation = match ? this.installations.get(Number(match[1])) : null;
    if (!installation) return json(404, { message: "Not Found" });
    const repositories = repoList(installation).map((repo) => ({
      id: repo.id,
      name: repo.name,
      owner: { login: repo.owner },
      private: repo.isPrivate,
      default_branch: repo.defaultBranch,
      permissions: { admin: repo.admins.has(user.login), push: repo.admins.has(user.login), pull: true },
    }));
    return json(200, { total_count: repositories.length, repositories });
  }

  #installationToken(jwt, installationId, body) {
    if (!this.#validJwt(jwt)) return json(401, { message: "A JSON web token could not be decoded" });
    const installation = this.installations.get(installationId);
    if (!installation || installation.suspended) return json(404, { message: "Not Found" });
    const repoIds = Array.isArray(body.repository_ids) ? body.repository_ids : [...installation.repos];
    if (repoIds.some((repoId) => !installation.repos.has(repoId))) return json(422, { message: "Unprocessable" });
    const token = `ghs_${randomBytes(12).toString("hex")}`;
    this.tokens.set(token, { installationId, repoIds, permissions: body.permissions ?? {} });
    return json(201, { token, expires_at: new Date(Date.now() + 3_600_000).toISOString(), permissions: body.permissions });
  }

  #validJwt(jwt) {
    const [head, payload, signature] = jwt.split(".");
    if (!head || !payload || !signature) return false;
    try {
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      const now = Date.now() / 1000;
      if (claims.iss !== this.app.clientId || claims.exp < now || claims.exp - now > 600 || claims.iat > now) return false;
      if (!this.app.publicKey) return true;
      return createVerify("RSA-SHA256")
        .update(`${head}.${payload}`)
        .verify(this.app.publicKey, Buffer.from(signature, "base64url"));
    } catch {
      return false;
    }
  }

  #repoRoutes(repo, grant, method, rest, url, body) {
    const allows = (permission, level) => {
      const granted = grant.permissions[permission];
      return granted === "write" || (level === "read" && granted === "read");
    };
    const denied = () => json(403, { message: "Resource not accessible by integration" });
    let match;

    if (method === "GET" && (match = /^branches\/(.+)$/.exec(rest))) {
      if (!allows("contents", "read")) return denied();
      const name = decodeURIComponent(match[1]);
      const branch = repo.branches.get(name);
      if (!branch) return json(404, { message: "Branch not found" });
      return json(200, { name, commit: { sha: branch.sha }, protected: repo.protectedBranch && name === repo.defaultBranch });
    }

    if ((match = /^contents\/(.+)$/.exec(rest))) {
      const path = decodeURIComponent(match[1]);
      if (method === "GET") {
        if (!allows("contents", "read")) return denied();
        const file = repo.branches.get(url.searchParams.get("ref") ?? repo.defaultBranch)?.files.get(path);
        if (!file) return json(404, { message: "Not Found" });
        return json(200, { path, sha: file.sha, encoding: "base64", content: Buffer.from(file.text).toString("base64") });
      }
      if (method === "PUT") {
        if (!allows("contents", "write")) return denied();
        // Workflow files need the separate "workflows" permission.
        if (path.startsWith(".github/workflows/") && !allows("workflows", "write")) return denied();
        const branch = repo.branches.get(body.branch ?? repo.defaultBranch);
        if (!branch) return json(404, { message: "Branch not found" });
        const existing = branch.files.get(path);
        if (existing && existing.sha !== body.sha) return json(409, { message: "sha does not match" });
        const text = Buffer.from(body.content ?? "", "base64").toString("utf8");
        branch.files.set(path, { text, sha: sha(text) });
        branch.sha = this.#commit(repo, branch.sha, branch.files, `${path}:${text}`);
        return json(existing ? 200 : 201, { content: { path, sha: sha(text) } });
      }
    }

    if (method === "POST" && rest === "git/refs") {
      if (!allows("contents", "write")) return denied();
      const name = String(body.ref ?? "").replace(/^refs\/heads\//, "");
      if (repo.branches.has(name)) return json(422, { message: "Reference already exists" });
      const from = repo.commits.get(body.sha);
      if (!from) return json(422, { message: "Object does not exist" });
      repo.branches.set(name, { sha: body.sha, files: new Map(from.files) });
      return json(201, { ref: body.ref, object: { sha: body.sha } });
    }

    if ((match = /^git\/refs\/heads\/(.+)$/.exec(rest)) && (method === "PATCH" || method === "DELETE")) {
      if (!allows("contents", "write")) return denied();
      const name = decodeURIComponent(match[1]);
      const branch = repo.branches.get(name);
      if (!branch) return json(422, { message: "Reference does not exist" });
      if (method === "DELETE") {
        if (name === repo.defaultBranch) return json(422, { message: "Cannot delete the default branch" });
        repo.branches.delete(name);
        return json(204, null);
      }
      const to = repo.commits.get(body.sha);
      if (!to) return json(422, { message: "Object does not exist" });
      if (body.force !== true && !this.#isAncestor(repo, branch.sha, body.sha)) return json(422, { message: "Update is not a fast forward" });
      repo.branches.set(name, { sha: body.sha, files: new Map(to.files) });
      return json(200, { ref: `refs/heads/${name}`, object: { sha: body.sha } });
    }

    if (method === "GET" && (match = /^git\/trees\/([^/?]+)$/.exec(rest))) {
      if (!allows("contents", "read")) return denied();
      // A branch name or a commit id, as GitHub accepts.
      const ref = decodeURIComponent(match[1]);
      const files = repo.branches.get(ref)?.files ?? repo.commits.get(ref)?.files;
      if (!files) return json(404, { message: "Not Found" });
      // Like GitHub with `recursive`: every folder ("tree") and every file ("blob"), by path.
      const folders = new Set();
      for (const path of files.keys()) {
        const parts = path.split("/");
        for (let depth = 1; depth < parts.length; depth += 1) folders.add(parts.slice(0, depth).join("/"));
      }
      const tree = [...[...folders].map((path) => ({ path, type: "tree" })), ...[...files.keys()].map((path) => ({ path, type: "blob" }))];
      return json(200, { sha: ref, tree, truncated: false });
    }

    if (method === "GET" && (match = /^compare\/(.+)\.\.\.(.+)$/.exec(rest))) {
      if (!allows("contents", "read")) return denied();
      const base = repo.branches.get(decodeURIComponent(match[1]));
      const head = repo.branches.get(decodeURIComponent(match[2]));
      if (!base || !head) return json(404, { message: "Not Found" });
      // What `head` changed since it left `base`: compared with their common ancestor, as a pull request is.
      const { files: changed, mergeBase } = this.#changes(repo, base, head);
      const files = changed.map((file) => ({ filename: file.filename, status: file.status, additions: file.additions, deletions: file.deletions, changes: file.changes }));
      let ahead = 0;
      for (let at = head.sha; at && at !== mergeBase; at = repo.commits.get(at)?.parent ?? null) ahead += 1;
      let behind = 0;
      for (let at = base.sha; at && at !== mergeBase; at = repo.commits.get(at)?.parent ?? null) behind += 1;
      return json(200, { status: ahead && behind ? "diverged" : ahead ? "ahead" : behind ? "behind" : "identical", ahead_by: ahead, behind_by: behind, total_commits: ahead, files: files.slice(0, 300) });
    }

    if (rest === "pulls") {
      if (method === "GET") {
        if (!allows("pull_requests", "read")) return denied();
        const head = (url.searchParams.get("head") ?? "").split(":")[1];
        return json(
          200,
          repo.pulls
            .filter((pull) => pull.state === "open" && (!head || pull.head === head))
            .map((pull) => ({ number: pull.number, html_url: pull.htmlUrl, state: pull.state })),
        );
      }
      if (method === "POST") {
        if (!allows("pull_requests", "write")) return denied();
        const head = repo.branches.get(body.head);
        const base = repo.branches.get(body.base);
        if (!head || !base) return json(422, { message: "Validation Failed" });
        const same = head.files.size === base.files.size && [...head.files].every(([path, file]) => base.files.get(path)?.sha === file.sha);
        if (same) return json(422, { message: "No commits between branches" });
        const number = repo.pulls.length + 1;
        const pull = {
          number,
          head: body.head,
          base: body.base,
          title: body.title,
          body: body.body,
          draft: body.draft === true,
          state: "open",
          merged: false,
          nodeId: `PR_${randomBytes(8).toString("hex")}`,
          headSha: head.sha,
          htmlUrl: `${this.webUrl ?? "https://github.test"}/${repo.owner}/${repo.name}/pull/${number}`,
        };
        repo.pulls.push(pull);
        return json(201, { number, html_url: pull.htmlUrl });
      }
    }

    if (method === "PATCH" && (match = /^pulls\/(\d+)$/.exec(rest))) {
      if (!allows("pull_requests", "write")) return denied();
      const pull = repo.pulls.find((candidate) => candidate.number === Number(match[1]));
      if (!pull) return json(404, { message: "Not Found" });
      if (typeof body.body === "string") pull.body = body.body;
      if (typeof body.title === "string") pull.title = body.title;
      if (body.state === "closed" && pull.state === "open") pull.state = "closed";
      return json(200, { number: pull.number, html_url: pull.htmlUrl, state: pull.state });
    }

    if ((match = /^pulls\/(\d+)(\/files|\/merge)?$/.exec(rest)) && (method === "GET" || method === "PUT")) {
      const pull = repo.pulls.find((candidate) => candidate.number === Number(match[1]));
      const head = pull ? repo.branches.get(pull.head) : null;
      const base = pull ? repo.branches.get(pull.base) : null;
      if (pull && head) pull.headSha = head.sha;

      if (method === "GET" && !match[2]) {
        if (!allows("pull_requests", "read")) return denied();
        if (!pull) return json(404, { message: "Not Found" });
        const changed = head && base && !pull.merged ? this.#changes(repo, base, head).files : [];
        return json(200, {
          number: pull.number,
          node_id: pull.nodeId,
          state: pull.state,
          merged: pull.merged,
          draft: pull.draft,
          mergeable: pull.state !== "open" || pull.computing ? null : !pull.conflict,
          mergeable_state: pull.conflict ? "dirty" : pull.draft ? "draft" : "clean",
          head: { ref: pull.head, sha: pull.headSha },
          base: { ref: pull.base },
          additions: changed.reduce((sum, file) => sum + file.additions, 0),
          deletions: changed.reduce((sum, file) => sum + file.deletions, 0),
          changed_files: changed.length,
          html_url: pull.htmlUrl,
        });
      }

      if (method === "GET" && match[2] === "/files") {
        if (!allows("pull_requests", "read")) return denied();
        if (!pull || !head || !base) return json(404, { message: "Not Found" });
        const page = Number(url.searchParams.get("page") ?? 1);
        return json(200, this.#changes(repo, base, head).files.slice((page - 1) * 100, page * 100));
      }

      if (method === "PUT" && match[2] === "/merge") {
        // Merging writes to the base branch: GitHub asks for "contents: write".
        if (!allows("contents", "write") || !allows("pull_requests", "write")) return denied();
        if (!pull) return json(404, { message: "Not Found" });
        if (pull.state !== "open" || !head || !base) return json(405, { message: "Pull Request is not mergeable" });
        if (body.sha && body.sha !== head.sha) return json(409, { message: "Head branch was modified. Review and try the merge again." });
        if (pull.draft) return json(405, { message: "Pull Request is still a draft" });
        if (pull.conflict || pull.refuse) return json(405, { message: "Pull Request is not mergeable" });
        this.#merge(repo, pull);
        pull.mergedWith = { method: body.merge_method ?? "merge", title: body.commit_title ?? null, message: body.commit_message ?? null };
        return json(200, { merged: true, sha: base.sha, message: "Pull Request successfully merged" });
      }
    }

    if (method === "GET" && (match = /^commits\/([^/]+)\/(check-runs|status)$/.exec(rest))) {
      const reported = repo.checks.get(decodeURIComponent(match[1])) ?? { runs: [], statuses: { state: "pending", total: 0 } };
      if (match[2] === "check-runs") {
        if (!allows("checks", "read")) return denied();
        const runs = reported.runs.map((run, index) => ({ id: index + 1, name: run.name, status: run.status ?? "completed", conclusion: run.conclusion ?? null, app: { slug: run.app ?? "github-actions" } }));
        return json(200, { total_count: runs.length, check_runs: runs });
      }
      if (!allows("statuses", "read")) return denied();
      // As documented: "pending if there are no statuses".
      return json(200, { state: reported.statuses.total > 0 ? reported.statuses.state : "pending", total_count: reported.statuses.total, statuses: [] });
    }

    if (method === "POST" && (match = /^actions\/workflows\/([^/]+)\/dispatches$/.exec(rest))) {
      if (!allows("actions", "write")) return denied();
      const file = `.github/workflows/${decodeURIComponent(match[1])}`;
      // A workflow can only be started once its file is on the default branch.
      if (!repo.branches.get(repo.defaultBranch).files.has(file)) return json(404, { message: "Not Found" });
      const runId = id();
      const run = {
        id: runId,
        repositoryId: repo.id,
        file: decodeURIComponent(match[1]),
        inputs: body.inputs ?? {},
        displayTitle: `BuildSwipe ${decodeURIComponent(match[1]) === "buildswipe-qa.yml" ? "qa" : body.inputs?.mode} ${body.inputs?.ref}`,
        status: "queued",
        conclusion: null,
        jobs: [],
        htmlUrl: `${this.webUrl ?? "https://github.test"}/${repo.owner}/${repo.name}/actions/runs/${runId}`,
      };
      this.runs.set(runId, run);
      return json(200, { workflow_run_id: runId, run_url: `https://api.github.test/runs/${runId}`, html_url: run.htmlUrl });
    }

    if (method === "GET" && (match = /^actions\/runs\/(\d+)(\/jobs)?$/.exec(rest))) {
      if (!allows("actions", "read")) return denied();
      const run = this.runs.get(Number(match[1]));
      if (!run || run.repositoryId !== repo.id) return json(404, { message: "Not Found" });
      if (match[2]) return json(200, { total_count: run.jobs.length, jobs: run.jobs });
      return json(200, { id: run.id, status: run.status, conclusion: run.conclusion, html_url: run.htmlUrl, display_title: run.displayTitle });
    }

    return json(404, { message: "Not Found" });
  }
}
