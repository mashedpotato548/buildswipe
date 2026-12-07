import { and, asc, eq, isNull, ne, or } from "drizzle-orm";
import { can } from "@/features/access/roles";
import { interpretTestRun, TEST_TIMEOUT_MS, type TestFailure } from "@/features/github/run-result";
import { API_KEY_SECRET, isClaudeSecretName, normalizeSecretName } from "@/features/github/secret-name";
import { BUILD_WORKFLOW_FILE } from "@/features/github/workflows";
import { claudeLinks, memberships, orgs, repos, users } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { GitHubError, type GitHub } from "../github/client";
import { consumeRate, RATE_RULES } from "../rate-limit";
import { randomId } from "../secrets";
import type { Scope } from "../tenant";
import { recordAudit } from "./audit";
import { getRepo } from "./repos";

export type ClaudeLink = typeof claudeLinks.$inferSelect;
export type ClaudeStatus = "untested" | "testing" | "ok" | "failed";
export type CredentialMode = "subscription" | "api_key";

export type ClaudeLinkView = {
  secretName: string | null;
  status: ClaudeStatus | "none";
  failure: TestFailure | null;
  runUrl: string | null;
  mode: CredentialMode;
};

async function credentialMode(db: DbOrTx, scope: Scope): Promise<CredentialMode> {
  const [org] = await db.select({ mode: orgs.credentialMode }).from(orgs).where(eq(orgs.id, scope.orgId)).limit(1);
  return org?.mode ?? "subscription";
}

/** Only people who create requests have a Claude link: the agent runs on the requester's credential. */
function requireRequester(scope: Scope): void {
  if (!can(scope.role, "request.create")) throw new AppError("forbidden");
}

async function ownLink(db: DbOrTx, scope: Scope, repoId: string): Promise<ClaudeLink | null> {
  const [link] = await db
    .select()
    .from(claudeLinks)
    .where(and(eq(claudeLinks.repoId, repoId), eq(claudeLinks.userId, scope.userId), eq(claudeLinks.orgId, scope.orgId)))
    .limit(1);
  return link ?? null;
}

function view(link: ClaudeLink | null, mode: CredentialMode): ClaudeLinkView {
  return {
    secretName: link?.secretName ?? (mode === "api_key" ? API_KEY_SECRET : null),
    status: (link?.status as ClaudeStatus | undefined) ?? "none",
    failure: (link?.failure as TestFailure | null | undefined) ?? null,
    runUrl: link?.runUrl ?? null,
    mode,
  };
}

/**
 * Remembers which GitHub secret holds the viewer's Claude token in this
 * repository. The NAME only: a value shaped like a token never gets this far
 * (the route guard refuses it), and the name pattern would refuse it again.
 */
export async function saveSecretName(db: Db, scope: Scope, repoId: string, input: string): Promise<ClaudeLinkView> {
  requireRequester(scope);
  const repo = await getRepo(db, scope, repoId);
  const mode = await credentialMode(db, scope);
  const secretName = mode === "api_key" ? API_KEY_SECRET : normalizeSecretName(input);
  if (mode === "subscription" && !isClaudeSecretName(secretName)) throw new AppError("invalid");

  return db.transaction(async (tx) => {
    if (mode === "subscription") {
      // One person per secret: nobody runs the agent on a colleague's subscription.
      const [taken] = await tx
        .select({ id: claudeLinks.id })
        .from(claudeLinks)
        .where(
          and(
            eq(claudeLinks.repoId, repo.id),
            eq(claudeLinks.secretName, secretName),
            ne(claudeLinks.userId, scope.userId),
          ),
        )
        .limit(1);
      if (taken) throw new AppError("conflict");
    }
    const fresh = { secretName, status: "untested", failure: null, checkRef: null, runId: null, runUrl: null };
    const [link] = await tx
      .insert(claudeLinks)
      .values({ orgId: scope.orgId, repoId: repo.id, userId: scope.userId, ...fresh })
      .onConflictDoUpdate({ target: [claudeLinks.repoId, claudeLinks.userId], set: fresh })
      .returning();
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "claude.secretNamed",
      detail: { repo: `${repo.owner}/${repo.name}`, secret: secretName },
    });
    return view(link ?? null, mode);
  });
}

async function finish(
  db: DbOrTx,
  link: ClaudeLink,
  outcome: { status: "ok" } | { status: "failed"; failure: TestFailure },
  now: Date,
): Promise<ClaudeLink> {
  const [updated] = await db
    .update(claudeLinks)
    .set({
      status: outcome.status,
      failure: outcome.status === "failed" ? outcome.failure : null,
      checkedAt: now,
    })
    // Only the test we were waiting for may settle the link.
    .where(and(eq(claudeLinks.id, link.id), eq(claudeLinks.status, "testing")))
    .returning();
  return updated ?? link;
}

/**
 * "Run a test": starts the connection test inside the repository's own
 * GitHub Actions. We send the secret's name; GitHub reads the value there.
 */
export async function runClaudeTest(
  db: Db,
  github: GitHub,
  scope: Scope,
  repoId: string,
  now = new Date(),
): Promise<ClaudeLinkView> {
  requireRequester(scope);
  const repo = await getRepo(db, scope, repoId);
  const mode = await credentialMode(db, scope);
  let link = await ownLink(db, scope, repo.id);
  if (!link && mode === "api_key") {
    await saveSecretName(db, scope, repo.id, API_KEY_SECRET);
    link = await ownLink(db, scope, repo.id);
  }
  if (!link) throw new AppError("invalid");
  await consumeRate(db, `claudeTest:${scope.userId}`, RATE_RULES.claudeTest, now);

  const checkRef = randomId();
  const [testing] = await db
    .update(claudeLinks)
    .set({ status: "testing", failure: null, checkRef, runId: null, runUrl: null, requestedAt: now })
    .where(eq(claudeLinks.id, link.id))
    .returning();
  if (!testing) throw new AppError("notFound");

  let started: { runId: number | null; runUrl: string | null } | null = null;
  let failure: TestFailure = "workflowMissing";
  try {
    const token = await github.installationToken(repo.installationId, repo.githubRepoId, { actions: "write" });
    if (token) {
      started = await github.dispatchWorkflow(token, repo, BUILD_WORKFLOW_FILE, repo.defaultBranch, {
        mode: "test",
        ref: checkRef,
        credential_mode: mode,
        claude_secret: mode === "subscription" ? link.secretName : "",
      });
    } else {
      failure = "notStarted";
    }
  } catch (error) {
    if (!(error instanceof GitHubError) && !(error instanceof Error && error.name === "TimeoutError")) throw error;
    failure = "notStarted";
  }

  let result = testing;
  if (started) {
    const [withRun] = await db
      .update(claudeLinks)
      .set({ runId: started.runId, runUrl: started.runUrl })
      .where(eq(claudeLinks.id, link.id))
      .returning();
    result = withRun ?? testing;
  } else {
    result = await finish(db, testing, { status: "failed", failure }, now);
  }
  await recordAudit(db, {
    orgId: scope.orgId,
    actorId: scope.userId,
    action: "claude.tested",
    detail: { repo: `${repo.owner}/${repo.name}`, started: started !== null },
  });
  return view(result, mode);
}

/** Asks GitHub how the run ended and settles the link. Used by the webhook and by the fallback below. */
async function settleFromRun(db: DbOrTx, github: GitHub, link: ClaudeLink, runId: number, now: Date): Promise<ClaudeLink> {
  const [repo] = await db.select().from(repos).where(eq(repos.id, link.repoId)).limit(1);
  if (!repo) return link;
  const token = await github.installationToken(repo.installationId, repo.githubRepoId, { actions: "read" });
  if (!token) return link;
  const run = await github.getRun(token, repo, runId);
  if (!run || run.status !== "completed") return link;
  const jobs = await github.listRunJobs(token, repo, runId);
  return finish(db, link, interpretTestRun(run.conclusion, jobs), now);
}

/** The viewer's own link, for the guide. Settles a test whose webhook never came. */
export async function myClaudeLink(
  db: DbOrTx,
  github: GitHub | null,
  scope: Scope,
  repoId: string,
  now = new Date(),
): Promise<ClaudeLinkView> {
  requireRequester(scope);
  const repo = await getRepo(db, scope, repoId);
  const mode = await credentialMode(db, scope);
  let link = await ownLink(db, scope, repo.id);
  if (link?.status === "testing" && link.requestedAt) {
    const waited = now.getTime() - link.requestedAt.getTime();
    if (waited > TEST_TIMEOUT_MS) {
      link = await finish(db, link, { status: "failed", failure: link.runId ? "timedOut" : "notStarted" }, now);
    } else if (github && link.runId && waited > 20_000) {
      try {
        link = await settleFromRun(db, github, link, link.runId, now);
      } catch (error) {
        if (!(error instanceof GitHubError) && !(error instanceof Error && error.name === "TimeoutError")) throw error;
      }
    }
  }
  return view(link, mode);
}

export type MemberClaude = { name: string | null; email: string; status: ClaudeStatus | "none"; secretName: string | null };

/** For the Admin's checklist: who can run the agent in this repository. */
export async function listMemberClaude(db: DbOrTx, scope: Scope, repoId: string): Promise<MemberClaude[]> {
  if (!can(scope.role, "workspace.configure")) throw new AppError("forbidden");
  const repo = await getRepo(db, scope, repoId);
  const rows = await db
    .select({
      name: users.name,
      email: users.email,
      role: memberships.role,
      status: claudeLinks.status,
      secretName: claudeLinks.secretName,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(claudeLinks, and(eq(claudeLinks.userId, memberships.userId), eq(claudeLinks.repoId, repo.id)))
    .where(eq(memberships.orgId, scope.orgId))
    .orderBy(asc(users.email));
  return rows
    .filter((row) => can(row.role, "request.create"))
    .map((row) => ({
      name: row.name,
      email: row.email,
      status: (row.status as ClaudeStatus | null) ?? "none",
      secretName: row.secretName,
    }));
}

/**
 * A finished workflow run reported by GitHub. Matches it to the test we are
 * waiting for (by the reference in the run's title, or the run id GitHub gave
 * us at the start), inside the right repository only. The verdict itself is
 * then read from GitHub, not from the webhook.
 */
export async function settleFromWebhook(
  db: DbOrTx,
  github: GitHub,
  event: { githubRepoId: number; runId: number; checkRef: string | null },
  now = new Date(),
): Promise<boolean> {
  const [match] = await db
    .select({ link: claudeLinks })
    .from(claudeLinks)
    .innerJoin(repos, eq(repos.id, claudeLinks.repoId))
    .where(
      and(
        event.checkRef
          ? or(eq(claudeLinks.checkRef, event.checkRef), eq(claudeLinks.runId, event.runId))
          : eq(claudeLinks.runId, event.runId),
        eq(claudeLinks.status, "testing"),
        eq(repos.githubRepoId, event.githubRepoId),
        isNull(repos.removedAt),
      ),
    )
    .limit(1);
  if (!match) return false;
  await settleFromRun(db, github, match.link, event.runId, now);
  return true;
}
