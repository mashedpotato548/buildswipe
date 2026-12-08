import { and, desc, eq, isNull } from "drizzle-orm";
import { parsePreviewConfig } from "@/features/preview/config";
import { interpretJobRun, type JobRunFailure } from "@/features/github/run-result";
import { BUILD_WORKFLOW_FILE, MODE } from "@/features/github/workflows";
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
export const JOB_TIMEOUT_MS = 20 * 60_000;
const RUN_TOKEN_SECONDS = 30 * 60;

const isTransient = (error: unknown) => error instanceof GitHubError || (error instanceof Error && error.name === "TimeoutError");

function view(job: WorkflowJob): JobView {
  return {
    id: job.id,
    status: job.status === "done" ? "done" : job.status === "failed" ? "failed" : "running",
    failure: (job.failure as JobFailure | null) ?? null,
    runUrl: job.runUrl,
    startedAt: job.createdAt.toISOString(),
  };
}

async function finish(db: DbOrTx, job: WorkflowJob, outcome: { status: "done" } | { status: "failed"; failure: JobFailure }, now: Date): Promise<WorkflowJob> {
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

  const [org] = await db.select({ mode: orgs.credentialMode }).from(orgs).where(eq(orgs.id, scope.orgId)).limit(1);
  const mode = org?.mode ?? "subscription";
  const [link] = await db
    .select()
    .from(claudeLinks)
    .where(and(eq(claudeLinks.repoId, repo.id), eq(claudeLinks.userId, scope.userId), eq(claudeLinks.orgId, scope.orgId)))
    .limit(1);
  const claudeReady = mode === "api_key" || link?.status === "ok";

  // What the agent may read: the configuration to correct and the masked end of the failed logs.
  const context: Record<string, unknown> = { previous: null, lastTest: null };
  if (options.fix) {
    context.previous = readStoredConfig(await configRow(db, repo));
    context.lastTest = await lastTestLogs(db, repo);
  }

  const [job] = await db
    .insert(workflowJobs)
    .values({ orgId: scope.orgId, repoId: repo.id, kind: CONFIG_JOB, ref: randomId(), context, requestedBy: scope.userId, createdAt: now })
    .returning();
  if (!job) throw new AppError("notFound");
  await recordAudit(db, {
    orgId: scope.orgId,
    actorId: scope.userId,
    action: "preview.analyzed",
    detail: { repo: `${repo.owner}/${repo.name}`, fix: options.fix },
  });
  if (!claudeReady) return view(await finish(db, job, { status: "failed", failure: "claudeMissing" }, now));

  let started: { runId: number | null; runUrl: string | null } | null = null;
  let failure: JobFailure = "workflowMissing";
  try {
    const token = await github.installationToken(repo.installationId, repo.githubRepoId, { actions: "write" });
    if (token) {
      started = await github.dispatchWorkflow(token, repo, BUILD_WORKFLOW_FILE, repo.defaultBranch, {
        mode: CONFIG_JOB,
        ref: job.ref,
        credential_mode: mode,
        claude_secret: mode === "subscription" ? (link?.secretName ?? "") : "",
        run_token: signToken("workflow-run", { job: job.id }, RUN_TOKEN_SECONDS, now.getTime()),
      });
    } else {
      failure = "notStarted";
    }
  } catch (error) {
    if (!isTransient(error)) throw error;
    failure = "notStarted";
  }
  if (!started) return view(await finish(db, job, { status: "failed", failure }, now));
  const [withRun] = await db
    .update(workflowJobs)
    .set({ runId: started.runId, runUrl: started.runUrl })
    .where(eq(workflowJobs.id, job.id))
    .returning();
  return view(withRun ?? job);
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
  // A green run that sent nothing is still a failure: the result is the configuration, not the colour.
  return finish(db, job, { status: "failed", failure: outcome.status === "ok" ? "noAnswer" : outcome.failure }, now);
}

/** The latest configuration job of a repository. Settles one whose webhook never came. */
export async function latestConfigJob(db: DbOrTx, github: GitHub | null, repo: Repo, now = new Date()): Promise<JobView | null> {
  let job = await latest(db, repo);
  if (!job) return null;
  if (job.status === "running") {
    const waited = now.getTime() - job.createdAt.getTime();
    if (waited > JOB_TIMEOUT_MS) {
      job = await finish(db, job, { status: "failed", failure: job.runId ? "timedOut" : "notStarted" }, now);
    } else if (github && job.runId && waited > 20_000) {
      try {
        job = await settleFromRun(db, github, job, job.runId, now);
      } catch (error) {
        if (!isTransient(error)) throw error;
      }
    }
  }
  return view(job);
}

/** A finished workflow run reported by GitHub: finds the job by the reference in the run's title, in that repository only. */
export async function settleJobFromWebhook(
  db: DbOrTx,
  github: GitHub,
  event: { githubRepoId: number; runId: number; ref: string },
  now = new Date(),
): Promise<boolean> {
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
  if (!match) return false;
  await settleFromRun(db, github, match.job, event.runId, now);
  return true;
}

// ---- What the workflow itself may do, with its run token ---------------------

/** The job a run token was signed for, or `null`. */
export function readRunToken(token: string | null, now = Date.now()): string | null {
  const data = readToken<{ job?: unknown }>("workflow-run", token, now);
  return typeof data?.job === "string" ? data.job : null;
}

async function runningJob(db: DbOrTx, jobId: string): Promise<{ job: WorkflowJob; repo: Repo }> {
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
    await finish(db, job, { status: "failed", failure: "badAnswer" }, now);
    return { accepted: false };
  }
  await db.transaction(async (tx) => {
    const settled = await finish(tx, job, { status: "done" }, now);
    if (settled.status === "done" && settled.finishedAt?.getTime() === now.getTime()) {
      await storeConfig(tx, repo, parsed.config, { source: "agent", userId: job.requestedBy, jobId: job.id }, now);
    }
  });
  return { accepted: true };
}
