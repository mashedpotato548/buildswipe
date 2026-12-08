import "server-only";
import { createSign } from "node:crypto";
import type { GitHubAppConfig } from "../env";

/**
 * The few GitHub calls this application makes, and nothing else. Written
 * against the REST documentation read on 2026-12-07 (docs/DECISIONS.md §2).
 * Tokens are passed in and handed back to the caller, never logged or stored.
 */

const API_VERSION = "2026-03-10";
const TIMEOUT_MS = 8_000;
const MAX_PAGES = 5;

export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number, summary: string) {
    // The summary names the call, never a token or a response body.
    super(`GitHub ${summary} answered ${status}`);
    this.name = "GitHubError";
    this.status = status;
  }
}

export type RepoRef = { owner: string; name: string };

export type AdminRepo = {
  installationId: number;
  githubRepoId: number;
  owner: string;
  name: string;
  defaultBranch: string;
  isPrivate: boolean;
};

export type RunJob = {
  name: string;
  conclusion: string | null;
  steps: { name: string; conclusion: string | null }[];
};

export type Run = { id: number; status: string | null; conclusion: string | null; htmlUrl: string | null };

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

/** A ten-minute proof that we are our GitHub App (RS256, as GitHub requires). */
export function appJwt(config: Pick<GitHubAppConfig, "clientId" | "privateKey">, now = Date.now()): string {
  const seconds = Math.floor(now / 1000);
  const head = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  // Issued a minute in the past to tolerate clock drift; GitHub allows ten minutes at most.
  const body = base64url(JSON.stringify({ iat: seconds - 60, exp: seconds + 540, iss: config.clientId }));
  const signature = createSign("RSA-SHA256").update(`${head}.${body}`).sign(config.privateKey);
  return `${head}.${body}.${base64url(signature)}`;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export function createGitHub(config: GitHubAppConfig, fetchImpl: typeof fetch = fetch) {
  async function call(
    summary: string,
    method: string,
    url: string,
    options: { token?: string; body?: Json; allow?: number[] } = {},
  ): Promise<{ status: number; json: unknown }> {
    const response = await fetchImpl(url, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": API_VERSION,
        "user-agent": "buildswipe",
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.body ? { "content-type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok && !options.allow?.includes(response.status)) {
      throw new GitHubError(response.status, summary);
    }
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json };
  }

  const api = (path: string) => `${config.apiUrl}${path}`;
  const repoPath = (repo: RepoRef) => `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;

  async function pages(summary: string, path: string, token: string, key: string): Promise<Json[]> {
    const all: Json[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const separator = path.includes("?") ? "&" : "?";
      const { json } = await call(summary, "GET", api(`${path}${separator}per_page=100&page=${page}`), { token });
      const items = isObject(json) && Array.isArray(json[key]) ? (json[key] as unknown[]).filter(isObject) : [];
      all.push(...items);
      if (items.length < 100) break;
    }
    return all;
  }

  return {
    /** Where a person authorizes our App to see which installations they can access. */
    authorizeUrl(state: string, redirectUri: string): string {
      const query = new URLSearchParams({ client_id: config.clientId, state, redirect_uri: redirectUri });
      return `${config.webUrl}/login/oauth/authorize?${query}`;
    },

    installUrl(): string {
      return `${config.webUrl}/apps/${encodeURIComponent(config.slug)}/installations/new`;
    },

    /** Trades the one-time code GitHub gave the person's browser for their short-lived token. */
    async exchangeCode(code: string): Promise<string | null> {
      const query = new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, code });
      const response = await fetchImpl(`${config.webUrl}/login/oauth/access_token`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
        body: query.toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (!response.ok) throw new GitHubError(response.status, "code exchange");
      const text = await response.text();
      // JSON when the Accept header is honoured, form-encoded otherwise.
      try {
        const json: unknown = JSON.parse(text);
        return isObject(json) ? str(json.access_token) : null;
      } catch {
        return new URLSearchParams(text).get("access_token");
      }
    },

    /**
     * The repositories this person ADMINISTERS among those our App is
     * installed on. This is the check GitHub recommends instead of trusting
     * an `installation_id` found in a URL, tightened to repository admins: a
     * read-only collaborator must not be able to connect someone's repository.
     */
    async listAdminRepos(userToken: string): Promise<AdminRepo[]> {
      const installations = await pages("user installations", "/user/installations", userToken, "installations");
      const found: AdminRepo[] = [];
      for (const installation of installations) {
        const installationId = num(installation.id);
        if (installationId === null || installation.suspended_at) continue;
        const repositories = await pages(
          "user installation repositories",
          `/user/installations/${installationId}/repositories`,
          userToken,
          "repositories",
        );
        for (const repository of repositories) {
          const permissions = isObject(repository.permissions) ? repository.permissions : {};
          const owner = isObject(repository.owner) ? str(repository.owner.login) : null;
          const id = num(repository.id);
          const name = str(repository.name);
          if (permissions.admin !== true || id === null || !owner || !name) continue;
          found.push({
            installationId,
            githubRepoId: id,
            owner,
            name,
            defaultBranch: str(repository.default_branch) ?? "main",
            isPrivate: repository.private === true,
          });
        }
      }
      return found;
    },

    /**
     * A one-hour token limited to ONE repository and to the permissions named.
     * `null` when the installation is gone or no longer covers the repository.
     */
    async installationToken(
      installationId: number,
      githubRepoId: number,
      permissions: Record<string, "read" | "write">,
    ): Promise<string | null> {
      const { status, json } = await call(
        "installation token",
        "POST",
        api(`/app/installations/${installationId}/access_tokens`),
        { token: appJwt(config), body: { repository_ids: [githubRepoId], permissions }, allow: [403, 404, 422] },
      );
      if (status !== 201) return null;
      return isObject(json) ? str(json.token) : null;
    },

    async getBranch(token: string, repo: RepoRef, branch: string): Promise<{ sha: string; protected: boolean } | null> {
      const { status, json } = await call(
        "branch",
        "GET",
        api(`${repoPath(repo)}/branches/${encodeURIComponent(branch)}`),
        { token, allow: [404] },
      );
      if (status === 404 || !isObject(json) || !isObject(json.commit)) return null;
      const sha = str(json.commit.sha);
      return sha ? { sha, protected: json.protected === true } : null;
    },

    async getFile(token: string, repo: RepoRef, path: string, ref: string): Promise<{ text: string; sha: string } | null> {
      const { status, json } = await call(
        "file",
        "GET",
        api(`${repoPath(repo)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`),
        { token, allow: [404] },
      );
      if (status === 404 || !isObject(json)) return null;
      const content = str(json.content);
      const sha = str(json.sha);
      if (content === null || !sha) return null;
      return { text: Buffer.from(content, "base64").toString("utf8"), sha };
    },

    async createBranch(token: string, repo: RepoRef, branch: string, sha: string): Promise<"created" | "exists"> {
      const { status } = await call("create branch", "POST", api(`${repoPath(repo)}/git/refs`), {
        token,
        body: { ref: `refs/heads/${branch}`, sha },
        allow: [422],
      });
      return status === 422 ? "exists" : "created";
    },

    /** Moves a branch forward to a commit. `false` when that would not be a fast-forward: nothing is overwritten. */
    async advanceBranch(token: string, repo: RepoRef, branch: string, sha: string): Promise<boolean> {
      const { status } = await call("move branch", "PATCH", api(`${repoPath(repo)}/git/refs/heads/${branch.split("/").map(encodeURIComponent).join("/")}`), {
        token,
        body: { sha, force: false },
        allow: [409, 422],
      });
      return status === 200;
    },

    async deleteBranch(token: string, repo: RepoRef, branch: string): Promise<void> {
      await call("delete branch", "DELETE", api(`${repoPath(repo)}/git/refs/heads/${branch.split("/").map(encodeURIComponent).join("/")}`), {
        token,
        allow: [404, 409, 422],
      });
    },

    /**
     * What `head` changes compared with where it left `base` (what a pull
     * request between the two would show). GitHub lists at most 300 files:
     * `complete` is false at that size, and the caller must refuse.
     */
    async compare(token: string, repo: RepoRef, base: string, head: string): Promise<{ behindBy: number; aheadBy: number; files: string[]; complete: boolean } | null> {
      const side = (name: string) => name.split("/").map(encodeURIComponent).join("/");
      const { status, json } = await call("compare", "GET", api(`${repoPath(repo)}/compare/${side(base)}...${side(head)}?per_page=1`), { token, allow: [404] });
      if (status === 404 || !isObject(json) || !Array.isArray(json.files)) return null;
      const files: string[] = [];
      let readable = true;
      for (const file of json.files) {
        const name = isObject(file) ? str(file.filename) : null;
        if (!name) readable = false;
        else files.push(name);
        // A renamed file leaves its old place: both names count as changed.
        const previous = isObject(file) ? str(file.previous_filename) : null;
        if (previous) files.push(previous);
      }
      return { behindBy: num(json.behind_by) ?? 0, aheadBy: num(json.ahead_by) ?? 0, files, complete: readable && json.files.length < 300 };
    },

    async putFile(
      token: string,
      repo: RepoRef,
      file: { path: string; branch: string; text: string; message: string; sha?: string },
    ): Promise<void> {
      await call(
        "write file",
        "PUT",
        api(`${repoPath(repo)}/contents/${file.path.split("/").map(encodeURIComponent).join("/")}`),
        {
          token,
          body: {
            message: file.message,
            content: Buffer.from(file.text, "utf8").toString("base64"),
            branch: file.branch,
            ...(file.sha ? { sha: file.sha } : {}),
          },
        },
      );
    },

    async findOpenPull(token: string, repo: RepoRef, branch: string): Promise<{ number: number; url: string } | null> {
      const head = encodeURIComponent(`${repo.owner}:${branch}`);
      const { json } = await call("pull requests", "GET", api(`${repoPath(repo)}/pulls?state=open&head=${head}`), {
        token,
      });
      const first = Array.isArray(json) ? json.find(isObject) : null;
      const number = first ? num(first.number) : null;
      const url = first ? str(first.html_url) : null;
      return number !== null && url ? { number, url } : null;
    },

    async createPull(
      token: string,
      repo: RepoRef,
      pull: { title: string; head: string; base: string; body: string; draft?: boolean },
    ): Promise<{ number: number; url: string }> {
      const { json } = await call("create pull request", "POST", api(`${repoPath(repo)}/pulls`), {
        token,
        body: pull,
      });
      const number = isObject(json) ? num(json.number) : null;
      const url = isObject(json) ? str(json.html_url) : null;
      if (number === null || !url) throw new GitHubError(502, "create pull request (unreadable answer)");
      return { number, url };
    },

    /** Rewrites the description of a pull request we opened. */
    async updatePull(token: string, repo: RepoRef, number: number, change: { body: string }): Promise<void> {
      await call("update pull request", "PATCH", api(`${repoPath(repo)}/pulls/${number}`), { token, body: change });
    },

    /** Starts a workflow. `null` when the workflow file is not on the default branch yet. */
    async dispatchWorkflow(
      token: string,
      repo: RepoRef,
      file: string,
      ref: string,
      inputs: Record<string, string>,
    ): Promise<{ runId: number | null; runUrl: string | null } | null> {
      const { status, json } = await call(
        "workflow dispatch",
        "POST",
        api(`${repoPath(repo)}/actions/workflows/${encodeURIComponent(file)}/dispatches`),
        { token, body: { ref, inputs }, allow: [404, 422] },
      );
      if (status === 404 || status === 422) return null;
      return isObject(json)
        ? { runId: num(json.workflow_run_id), runUrl: str(json.html_url) }
        : { runId: null, runUrl: null };
    },

    async getRun(token: string, repo: RepoRef, runId: number): Promise<Run | null> {
      const { status, json } = await call("workflow run", "GET", api(`${repoPath(repo)}/actions/runs/${runId}`), {
        token,
        allow: [404],
      });
      if (status === 404 || !isObject(json)) return null;
      return { id: runId, status: str(json.status), conclusion: str(json.conclusion), htmlUrl: str(json.html_url) };
    },

    async listRunJobs(token: string, repo: RepoRef, runId: number): Promise<RunJob[]> {
      const jobs = await pages("workflow jobs", `${repoPath(repo)}/actions/runs/${runId}/jobs`, token, "jobs");
      return jobs.map((job) => ({
        name: str(job.name) ?? "",
        conclusion: str(job.conclusion),
        steps: (Array.isArray(job.steps) ? job.steps.filter(isObject) : []).map((step) => ({
          name: str(step.name) ?? "",
          conclusion: str(step.conclusion),
        })),
      }));
    },
  };
}

export type GitHub = ReturnType<typeof createGitHub>;
