import { and, desc, eq, isNull } from "drizzle-orm";
import { parsePreviewConfig } from "@/features/preview/config";
import { interpretJobRun, type JobRunFailure } from "@/features/github/run-result";
import { BUILD_WORKFLOW_FILE, MODE, QA_MODE, QA_WORKFLOW_FILE } from "@/features/github/workflows";
import { claudeLinks, orgs, repos, workflowJobs } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { GitHubError, type GitHub } from "../github/client";
import { consumeRate, RATE_RULES } from "../rate-limit";
import { randomId, readToken, signToken } from "../secrets";
import { requirePermission, type Scope } from "../tenant";
import { recordAudit } from "./audit";
import { configRow, readStoredConfig, storeConfig } from "./preview-config";
import { lastTestLogs } from "./previews";
import { getRepo, type Repo } from "./repos";

/**
 * Work we ask a repository's own GitHub Actions to do with Claude, and whose
 * result comes back to us (PROMPT_MVP §6.3: the configuration agent).
 *
 * The workflow talks to BuildSwipe with a run token: signed, short-lived,
 * tied to ONE job. It can read that job's context and post that job's
 * result, nothing else. What it posts is data from a repository we do not
 * trust: validated against a strict shape, then shown to a human.
 */
export type WorkflowJob = typeof workflowJobs.$inferSelect;

export type JobFailure =
  | JobRunFailure
  | "claudeMissing" // the Admin has no tested Claude secret in this repository
  | "noAnswer" // the run ended without sending a configuration
  | "badAnswer"; // what it sent is not a valid configuration

export type JobView = {
  id: string;
  status: "running" | "done" | "failed";
  failure: JobFailure | null;
  runUrl: string | null;
  startedAt: string;
};

export const CONFIG_JOB = MODE.previewConfig;
export const BUILD_JOB = MODE.build;
export const QA_JOB = QA_MODE;
export const JOB_TIMEOUT_MS = 20 * 60_000;
const RUN_TOKEN_SECONDS = 30 * 60;
/** A build: 30 minutes of agent, the publication, then up to 25 minutes as the preview's clock. */
export const BUILD_TIMEOUT_MS = 80 * 60_000;
const BUILD_TOKEN_SECONDS = 80 * 60;
/** Filmed QA: at most 45 minutes of tests, plus the installation of the browser and the sending of the recordings. */
export const QA_TIMEOUT_MS = 80 * 60_000;
const QA_TOKEN_SECONDS = 80 * 60;

const timeoutOf = (job: Pick<WorkflowJob, "kind">) => (job.kind === BUILD_JOB ? BUILD_TIMEOUT_MS : job.kind === QA_JOB ? QA_TIMEOUT_MS : JOB_TIMEOUT_MS);
const tokenSecondsOf = (kind: string) => (kind === BUILD_JOB ? BUILD_TOKEN_SECONDS : kind === QA_JOB ? QA_TOKEN_SECONDS : RUN_TOKEN_SECONDS);

const isTransient = (error: unknown) => error instanceof GitHubError || (error instanceof Error && error.name === "TimeoutError");

export function jobView(job: WorkflowJob): JobView {
  return {
    id: job.id,
    status: job.status === "done" ? "done" : job.status === "failed" ? "failed" : "running",
    failure: (job.failure as JobFailure | null) ?? null,
    runUrl: job.runUrl,
    startedAt: job.createdAt.toISOString(),
  };
}

export async function finishJob(db: DbOrTx, job: WorkflowJob, outcome: { status: "done" } | { status: "failed"; failure: JobFailure }, now: Date): Promise<WorkflowJob> {
  const [updated] = await db
    .update(workflowJobs)
    .set({ status: outcome.status, failure: outcome.status === "failed" ? outcome.failure : null, finishedAt: now })
    // Only a job that is still waiting can be settled: the first verdict stays.
    .where(and(eq(workflowJobs.id, job.id), eq(workflowJobs.status, "running")))
    .returning();
  if (updated) return updated;
  const [current] = await db.select().from(workflowJobs).where(eq(workflowJobs.id, job.id)).limit(1);
  return current ?? job;
}

async function latest(db: DbOrTx, repo: Repo): Promise<WorkflowJob | null> {
  const [job] = await db
    .select()
    .from(workflowJobs)
    .where(and(eq(workflowJobs.repoId, repo.id), eq(workflowJobs.orgId, repo.orgId), eq(workflowJobs.kind, CONFIG_JOB)))
    .orderBy(desc(workflowJobs.createdAt))
    .limit(1);
  return job ?? null;
}

/**
 * "Set up preview" and "Ask the agent to fix": starts the configuration
 * agent in the repository's GitHub Actions, on the Admin's own Claude secret.
 */
export async function startConfigJob(
  db: Db,
  github: GitHub,
  scope: Scope,
  repoId: string,
  options: { fix: boolean },
  now = new Date(),
): Promise<JobView> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  const running = await latest(db, repo);
  if (running?.status === "running" && now.getTime() - running.createdAt.getTime() < JOB_TIMEOUT_MS) throw new AppError("conflict");
  await consumeRate(db, `previewAnalyze:${scope.orgId}`, RATE_RULES.previewAnalyze, now);

  // What the agent may read: the configuration to correct and the masked end of the failed logs.
  const context: Record<string, unknown> = { previous: null, lastTest: null };
  if (options.fix) {
    context.previous = readStoredConfig(await configRow(db, repo));
    context.lastTest = await lastTestLogs(db, repo);
  }
  await recordAudit(db, {
    orgId: scope.orgId,
    actorId: scope.userId,
    action: "preview.analyzed",
    detail: { repo: `${repo.owner}/${repo.name}`, fix: options.fix },
  });
  return jobView(await startJob(db, github, { repo, kind: CONFIG_JOB, context, requestedBy: scope.userId, claudeUserId: scope.userId }, now));
}

/**
 * Creates a job and starts its workflow run in the repository's GitHub
 * Actions, on the Claude secret of `claudeUserId` (the Admin for the preview
 * configuration, the Requester for a build). A job that could not start is
 * returned already failed, with the reason.
 */
export async function startJob(
  db: Db,
  github: GitHub | null,
  input: {
    repo: Repo;
    kind: typeof CONFIG_JOB | typeof BUILD_JOB | typeof QA_JOB;
    context: Record<string, unknown>;
    requestedBy: string | null;
    claudeUserId: string | null;
    requestId?: string;
    /** Runs with the same group wait for each other on GitHub. */
    group?: string;
  },
  now = new Date(),
): Promise<WorkflowJob> {
  const { repo } = input;
  const [org] = await db.select({ mode: orgs.credentialMode }).from(orgs).where(eq(orgs.id, repo.orgId)).limit(1);
  const mode = org?.mode ?? "subscription";
  const [link] = input.claudeUserId
    ? await db
        .select()
        .from(claudeLinks)
        .where(and(eq(claudeLinks.repoId, repo.id), eq(claudeLinks.userId, input.claudeUserId), eq(claudeLinks.orgId, repo.orgId)))
        .limit(1)
    : [];
  const claudeReady = mode === "api_key" || link?.status === "ok";

  const [job] = await db
    .insert(workflowJobs)
    .values({
      orgId: repo.orgId,
      repoId: repo.id,
      kind: input.kind,
      requestId: input.requestId ?? null,
      ref: randomId(),
      context: input.context,
      requestedBy: input.requestedBy,
      createdAt: now,
    })
    .returning();
  if (!job) throw new AppError("notFound");
  if (!claudeReady) return finishJob(db, job, { status: "failed", failure: "claudeMissing" }, now);
  if (!github) return finishJob(db, job, { status: "failed", failure: "notStarted" }, now);

  let started: { runId: number | null; runUrl: string | null } | null = null;
  let failure: JobFailure = "workflowMissing";
  try {
    const token = await github.installationToken(repo.installationId, repo.githubRepoId, { actions: "write" });
    if (token) {
      // The QA workflow has one job and no "mode"; the build workflow chooses its job by mode.
      started = await github.dispatchWorkflow(token, repo, input.kind === QA_JOB ? QA_WORKFLOW_FILE : BUILD_WORKFLOW_FILE, repo.defaultBranch, {
        ...(input.kind === QA_JOB ? {} : { mode: input.kind }),
        ref: job.ref,
        credential_mode: mode,
        claude_secret: mode === "subscription" ? (link?.secretName ?? "") : "",
        run_token: signToken("workflow-run", { job: job.id }, tokenSecondsOf(input.kind), now.getTime()),
        ...(input.group ? { group: input.group } : {}),
      });
    } else {
      failure = "notStarted";
    }
  } catch (error) {
    if (!isTransient(error)) throw error;
    failure = "notStarted";
  }
  if (!started) return finishJob(db, job, { status: "failed", failure }, now);
  const [withRun] = await db
    .update(workflowJobs)
    .set({ runId: started.runId, runUrl: started.runUrl })
    .where(eq(workflowJobs.id, job.id))
    .returning();
  return withRun ?? job;
}

/** Reads the verdict from GitHub (never from a webhook's text) and settles the job. */
async function settleFromRun(db: DbOrTx, github: GitHub, job: WorkflowJob, runId: number, now: Date): Promise<WorkflowJob> {
  const [repo] = await db.select().from(repos).where(eq(repos.id, job.repoId)).limit(1);
  if (!repo) return job;
  const token = await github.installationToken(repo.installationId, repo.githubRepoId, { actions: "read" });
  if (!token) return job;
  const run = await github.getRun(token, repo, runId);
  if (!run || run.status !== "completed") return job;
  const outcome = interpretJobRun(run.conclusion, await github.listRunJobs(token, repo, runId));
  if (outcome.status === "failed") return finishJob(db, job, { status: "failed", failure: outcome.failure }, now);
  // A build that ran to its end is done: its result is the branch, which the request already knows about.
  if (job.kind === BUILD_JOB) return finishJob(db, job, { status: "done" }, now);
  // A green configuration run that sent nothing is still a failure: the result is the configuration, not the colour.
  return finishJob(db, job, { status: "failed", failure: "noAnswer" }, now);
}

/** Settles a job whose webhook never came: asks GitHub after a while, gives up after the time limit. */
export async function settleStaleJob(db: DbOrTx, github: GitHub | null, job: WorkflowJob, now = new Date()): Promise<WorkflowJob> {
  if (job.status !== "running") return job;
  const waited = now.getTime() - job.createdAt.getTime();
  if (waited > timeoutOf(job)) return finishJob(db, job, { status: "failed", failure: job.runId ? "timedOut" : "notStarted" }, now);
  if (github && job.runId && waited > 20_000) {
    try {
      return await settleFromRun(db, github, job, job.runId, now);
    } catch (error) {
      if (!isTransient(error)) throw error;
    }
  }
  return job;
}

/** The latest configuration job of a repository. Settles one whose webhook never came. */
export async function latestConfigJob(db: DbOrTx, github: GitHub | null, repo: Repo, now = new Date()): Promise<JobView | null> {
  const job = await latest(db, repo);
  return job ? jobView(await settleStaleJob(db, github, job, now)) : null;
}

/** A finished workflow run reported by GitHub: finds the job by the reference in the run's title, in that repository only. */
export async function settleJobFromWebhook(
  db: DbOrTx,
  github: GitHub,
  event: { githubRepoId: number; runId: number; ref: string },
  now = new Date(),
): Promise<WorkflowJob | null> {
  const [match] = await db
    .select({ job: workflowJobs })
    .from(workflowJobs)
    .innerJoin(repos, eq(repos.id, workflowJobs.repoId))
    .where(
      and(
        eq(workflowJobs.ref, event.ref),
        eq(workflowJobs.status, "running"),
        eq(repos.githubRepoId, event.githubRepoId),
        isNull(repos.removedAt),
      ),
    )
    .limit(1);
  if (!match) return null;
  return settleFromRun(db, github, match.job, event.runId, now);
}

// ---- What the workflow itself may do, with its run token ---------------------

/** The job a run token was signed for, or `null`. */
export function readRunToken(token: string | null, now = Date.now()): string | null {
  const data = readToken<{ job?: unknown }>("workflow-run", token, now);
  return typeof data?.job === "string" ? data.job : null;
}

export async function runningJob(db: DbOrTx, jobId: string): Promise<{ job: WorkflowJob; repo: Repo }> {
  const [row] = await db
    .select({ job: workflowJobs, repo: repos })
    .from(workflowJobs)
    .innerJoin(repos, eq(repos.id, workflowJobs.repoId))
    .where(and(eq(workflowJobs.id, jobId), eq(workflowJobs.status, "running"), isNull(repos.removedAt)))
    .limit(1);
  if (!row) throw new AppError("notFound");
  return row;
}

/** What the agent is given to read. Everything in it is data about the customer's own repository. */
export async function runContext(db: DbOrTx, jobId: string): Promise<Record<string, unknown>> {
  const { job } = await runningJob(db, jobId);
  return { kind: job.kind, context: job.context };
}

/** The agent's answer. Stored only if it has exactly the expected shape; a human reviews it before anything runs. */
export async function submitRunResult(db: Db, jobId: string, result: unknown, now = new Date()): Promise<{ accepted: boolean }> {
  const { job, repo } = await runningJob(db, jobId);
  if (job.kind !== CONFIG_JOB) throw new AppError("notFound");
  const parsed = parsePreviewConfig(result);
  if (!parsed.ok) {
    await finishJob(db, job, { status: "failed", failure: "badAnswer" }, now);
    return { accepted: false };
  }
  await db.transaction(async (tx) => {
    const settled = await finishJob(tx, job, { status: "done" }, now);
    if (settled.status === "done" && settled.finishedAt?.getTime() === now.getTime()) {
      await storeConfig(tx, repo, parsed.config, { source: "agent", userId: job.requestedBy, jobId: job.id }, now);
    }
  });
  return { accepted: true };
}
