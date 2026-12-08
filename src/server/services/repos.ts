import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import { buildChecklist, isReady, workflowState, type ChecklistItem } from "@/features/github/checklist";
import {
  BUILD_WORKFLOW_FILE,
  QA_WORKFLOW_FILE,
  readWorkflowVersion,
  renderBuildWorkflow,
  renderQaWorkflow,
  SETUP_BRANCH,
  SETUP_PULL,
  workflowPath,
} from "@/features/github/workflows";
import { claudeLinks, githubRepoGrants, previewConfigs, repos, type RepoFacts } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { GitHubError, type AdminRepo, type GitHub } from "../github/client";
import { consumeRate, RATE_RULES } from "../rate-limit";
import { requirePermission, type Scope, type Viewer } from "../tenant";
import { recordAudit } from "./audit";

/** How long GitHub's word that someone administers a repository stays usable. */
export const GRANT_MINUTES = 15;
/** Facts older than this are re-read from GitHub when someone looks. */
export const FACTS_MAX_AGE_MS = 30_000;
const MAX_GRANTS = 300;

export type Repo = typeof repos.$inferSelect;

const connected = isNull(repos.removedAt);

/**
 * Replaces what we know this person administers on GitHub. Called only with
 * GitHub's own answer to that person's authorization, never with anything
 * the browser sent.
 */
export async function replaceGrants(db: Db, viewer: Viewer, found: AdminRepo[], now = new Date()): Promise<number> {
  const expiresAt = new Date(now.getTime() + GRANT_MINUTES * 60_000);
  const unique = [...new Map(found.map((repo) => [repo.githubRepoId, repo])).values()];
  const rows = unique.slice(0, MAX_GRANTS).map((repo) => ({ ...repo, userId: viewer.id, expiresAt, createdAt: now }));
  await db.transaction(async (tx) => {
    await tx.delete(githubRepoGrants).where(eq(githubRepoGrants.userId, viewer.id));
    if (rows.length > 0) await tx.insert(githubRepoGrants).values(rows);
  });
  return rows.length;
}

export type RepoChoice = {
  grantId: string;
  fullName: string;
  isPrivate: boolean;
  /** here = already in this workspace; elsewhere = connected to another workspace. */
  taken: "no" | "here" | "elsewhere";
};

/** Repositories the viewer may connect right now. */
export async function listRepoChoices(db: DbOrTx, scope: Scope, now = new Date()): Promise<RepoChoice[]> {
  requirePermission(scope, "workspace.configure");
  const grants = await db
    .select()
    .from(githubRepoGrants)
    .where(and(eq(githubRepoGrants.userId, scope.userId), gt(githubRepoGrants.expiresAt, now)))
    .orderBy(asc(githubRepoGrants.owner), asc(githubRepoGrants.name));
  if (grants.length === 0) return [];
  // Only "taken or not" leaves this function about other workspaces: never which one.
  const existing = await db
    .select({ githubRepoId: repos.githubRepoId, orgId: repos.orgId })
    .from(repos)
    .where(and(connected, inArray(repos.githubRepoId, grants.map((grant) => grant.githubRepoId))));
  const owners = new Map(existing.map((row) => [row.githubRepoId, row.orgId]));
  return grants.map((grant) => {
    const owner = owners.get(grant.githubRepoId);
    return {
      grantId: grant.id,
      fullName: `${grant.owner}/${grant.name}`,
      isPrivate: grant.isPrivate,
      taken: owner === undefined ? "no" : owner === scope.orgId ? "here" : "elsewhere",
    };
  });
}

/** Connects a repository the Admin was just proven to administer. */
export async function connectRepo(db: Db, scope: Scope, grantId: string, now = new Date()): Promise<Repo> {
  requirePermission(scope, "workspace.configure");
  return db.transaction(async (tx) => {
    const [grant] = await tx
      .select()
      .from(githubRepoGrants)
      .where(
        and(
          eq(githubRepoGrants.id, grantId),
          eq(githubRepoGrants.userId, scope.userId),
          gt(githubRepoGrants.expiresAt, now),
        ),
      )
      .limit(1);
    if (!grant) throw new AppError("notFound");
    const [created] = await tx
      .insert(repos)
      .values({
        orgId: scope.orgId,
        installationId: grant.installationId,
        githubRepoId: grant.githubRepoId,
        owner: grant.owner,
        name: grant.name,
        defaultBranch: grant.defaultBranch,
        isPrivate: grant.isPrivate,
        connectedBy: scope.userId,
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning();
    // Already connected, here or in another workspace.
    if (!created) throw new AppError("conflict");
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "repo.connected",
      detail: { repo: `${grant.owner}/${grant.name}` },
    });
    return created;
  });
}

export async function listRepos(db: DbOrTx, scope: Scope): Promise<Repo[]> {
  return db
    .select()
    .from(repos)
    .where(and(eq(repos.orgId, scope.orgId), connected))
    .orderBy(asc(repos.owner), asc(repos.name));
}

/** A connected repository of THIS workspace, or 404. */
export async function getRepo(db: DbOrTx, scope: Scope, repoId: string): Promise<Repo> {
  const [repo] = await db
    .select()
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, scope.orgId), connected))
    .limit(1);
  if (!repo) throw new AppError("notFound");
  return repo;
}

export async function disconnectRepo(db: Db, scope: Scope, repoId: string, now = new Date()): Promise<void> {
  requirePermission(scope, "workspace.configure");
  await db.transaction(async (tx) => {
    const [removed] = await tx
      .update(repos)
      .set({ removedAt: now })
      .where(and(eq(repos.id, repoId), eq(repos.orgId, scope.orgId), connected))
      .returning({ owner: repos.owner, name: repos.name });
    if (!removed) throw new AppError("notFound");
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "repo.disconnected",
      detail: { repo: `${removed.owner}/${removed.name}` },
    });
  });
}

const UNREACHABLE: RepoFacts = {
  reachable: false,
  buildWorkflow: null,
  qaWorkflow: null,
  defaultBranchProtected: null,
};

/** Reads from GitHub what the checklist shows, and stores it. */
export async function refreshFacts(db: DbOrTx, github: GitHub, repo: Repo, now = new Date()): Promise<Repo> {
  let facts: RepoFacts = UNREACHABLE;
  let setupOpen = repo.setupPrNumber !== null;
  try {
    const token = await github.installationToken(repo.installationId, repo.githubRepoId, {
      contents: "read",
      pull_requests: "read",
    });
    if (token) {
      const branch = await github.getBranch(token, repo, repo.defaultBranch);
      if (branch) {
        const [build, qa, pull] = await Promise.all([
          github.getFile(token, repo, workflowPath(BUILD_WORKFLOW_FILE), repo.defaultBranch),
          github.getFile(token, repo, workflowPath(QA_WORKFLOW_FILE), repo.defaultBranch),
          setupOpen ? github.findOpenPull(token, repo, SETUP_BRANCH) : null,
        ]);
        facts = {
          reachable: true,
          buildWorkflow: build ? readWorkflowVersion(build.text, "build") : null,
          qaWorkflow: qa ? readWorkflowVersion(qa.text, "qa") : null,
          defaultBranchProtected: branch.protected,
        };
        setupOpen = pull !== null;
      }
    }
  } catch (error) {
    // GitHub is down or slow: keep the last known facts and try again at the next look.
    if (!(error instanceof GitHubError) && !(error instanceof Error && error.name === "TimeoutError")) throw error;
    if (repo.facts) return repo;
  }
  const [updated] = await db
    .update(repos)
    .set({
      facts,
      factsAt: now,
      ...(setupOpen ? {} : { setupPrNumber: null, setupPrUrl: null }),
    })
    .where(eq(repos.id, repo.id))
    .returning();
  return updated ?? repo;
}

export type RepoStatus = {
  id: string;
  fullName: string;
  defaultBranch: string;
  checklist: ChecklistItem[];
  ready: boolean;
  workflows: "missing" | "outdated" | "current";
  setupPullUrl: string | null;
  claude: { ok: number; total: number };
};

async function claudeCounts(db: DbOrTx, repoId: string): Promise<{ ok: number; total: number }> {
  const links = await db.select({ status: claudeLinks.status }).from(claudeLinks).where(eq(claudeLinks.repoId, repoId));
  return { ok: links.filter((link) => link.status === "ok").length, total: links.length };
}

export function toStatus(repo: Repo, claude: { ok: number; total: number }, previewHealthy = false): RepoStatus {
  const checklist = buildChecklist({
    facts: repo.facts,
    setupPullOpen: repo.setupPrNumber !== null,
    claudeOk: claude.ok,
    previewHealthy,
  });
  return {
    id: repo.id,
    fullName: `${repo.owner}/${repo.name}`,
    defaultBranch: repo.defaultBranch,
    checklist,
    ready: isReady(checklist),
    workflows: repo.facts?.reachable ? workflowState(repo.facts) : "missing",
    setupPullUrl: repo.setupPrUrl,
    claude,
  };
}

/** The live checklist of one repository. Re-reads GitHub when what we know is stale. */
export async function repoStatus(
  db: DbOrTx,
  github: GitHub | null,
  scope: Scope,
  repoId: string,
  now = new Date(),
): Promise<RepoStatus> {
  let repo = await getRepo(db, scope, repoId);
  const stale = !repo.factsAt || now.getTime() - repo.factsAt.getTime() > FACTS_MAX_AGE_MS;
  if (github && stale) repo = await refreshFacts(db, github, repo, now);
  const [preview] = await db
    .select({ healthy: previewConfigs.healthy })
    .from(previewConfigs)
    .where(eq(previewConfigs.repoId, repo.id))
    .limit(1);
  return toStatus(repo, await claudeCounts(db, repo.id), preview?.healthy === true);
}

/**
 * Opens (or updates) the pull request that adds our two workflow files.
 * A human merges it on GitHub: BuildSwipe never merges its own setup.
 */
export async function proposeSetup(
  db: Db,
  github: GitHub,
  app: { slug: string; url: string },
  scope: Scope,
  repoId: string,
  now = new Date(),
): Promise<{ url: string }> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  await consumeRate(db, `setup:${scope.orgId}`, RATE_RULES.proposeSetup, now);

  const token = await github.installationToken(repo.installationId, repo.githubRepoId, {
    contents: "write",
    pull_requests: "write",
    workflows: "write",
  });
  if (!token) throw new AppError("conflict");
  const base = await github.getBranch(token, repo, repo.defaultBranch);
  if (!base) throw new AppError("conflict");

  await github.createBranch(token, repo, SETUP_BRANCH, base.sha);
  const files = [
    { file: BUILD_WORKFLOW_FILE, text: renderBuildWorkflow({ appSlug: app.slug, appUrl: app.url }) },
    { file: QA_WORKFLOW_FILE, text: renderQaWorkflow({ appSlug: app.slug, appUrl: app.url }) },
  ];
  // One after the other: GitHub refuses concurrent writes to the same branch.
  for (const { file, text } of files) {
    const path = workflowPath(file);
    const existing = await github.getFile(token, repo, path, SETUP_BRANCH);
    if (existing?.text === text) continue;
    await github.putFile(token, repo, {
      path,
      branch: SETUP_BRANCH,
      text,
      message: SETUP_PULL.commit(file),
      sha: existing?.sha,
    });
  }

  let pull = await github.findOpenPull(token, repo, SETUP_BRANCH);
  if (!pull) {
    try {
      pull = await github.createPull(token, repo, {
        title: SETUP_PULL.title,
        head: SETUP_BRANCH,
        base: repo.defaultBranch,
        body: SETUP_PULL.body,
      });
    } catch (error) {
      // 422: nothing to merge (the files are already on the default branch).
      if (error instanceof GitHubError && error.status === 422) throw new AppError("conflict");
      throw error;
    }
  }
  await db.transaction(async (tx) => {
    await tx
      .update(repos)
      .set({ setupPrNumber: pull.number, setupPrUrl: pull.url, factsAt: null })
      .where(eq(repos.id, repo.id));
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "repo.setupProposed",
      detail: { repo: `${repo.owner}/${repo.name}`, pull: pull.number },
    });
  });
  return { url: pull.url };
}
