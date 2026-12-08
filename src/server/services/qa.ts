import { and, desc, eq } from "drizzle-orm";
import type { QaResult, QaStep } from "@/features/deck/types";
import {
  blockedOutcomes,
  MAX_POSTER_BYTES,
  MAX_QA_CRITERIA,
  MAX_VIDEO_BYTES,
  QA_REASONS,
  QA_RETENTION_DAYS,
  qaKey,
  qaMinutes,
  qaReportSchema,
  qaScore,
  settleReport,
  type QaOutcome,
  type QaScore,
} from "@/features/qa/run";
import { previews, qaRuns } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import type { GitHub } from "../github/client";
import { consumeRate, RATE_RULES } from "../rate-limit";
import type { SandboxProvider } from "../sandbox/types";
import type { StorageProvider, UploadTicket } from "../storage/types";
import { openPreviewForQa } from "./previews";
import type { Repo } from "./repos";
import { finishJob, QA_JOB, runningJob, startJob, type JobFailure, type WorkflowJob } from "./workflow-jobs";

/**
 * Filmed QA runs (PROMPT_MVP §6.7). The tests themselves run in the
 * customer's GitHub Actions, with the Requester's Claude credential, against
 * the request's preview. This file keeps what our side knows: one row per
 * run, the upload links the run asks for, and the report it sends back,
 * which is cleaned and checked against our storage before it is believed.
 *
 * Nothing here changes the status of a request: the request service does,
 * through the state machine.
 */
export type QaRun = typeof qaRuns.$inferSelect;

export type QaCriterionView = {
  text: string;
  result: QaResult;
  reason: string | null;
  attempts: number;
  hasVideo: boolean;
  durationSec: number;
  steps: QaStep[];
};

export type QaView = {
  id: string;
  status: "running" | "done" | "failed";
  /** Why the run brought back no report, when it failed. */
  failure: JobFailure | null;
  score: QaScore | null;
  criteria: QaCriterionView[];
  /** Recordings are deleted after 30 days; the verdicts stay. */
  recordingsExpired: boolean;
  startedAt: string;
  minutes: number;
};

const outcomesOf = (run: QaRun): QaOutcome[] => (Array.isArray(run.outcomes) ? (run.outcomes as unknown as QaOutcome[]) : []);
const expired = (run: QaRun, now: Date) => now.getTime() - run.createdAt.getTime() > QA_RETENTION_DAYS * 86_400_000;

export function qaOutcomes(run: QaRun): QaOutcome[] {
  return outcomesOf(run);
}

export function qaView(run: QaRun, now = new Date()): QaView {
  const outcomes = outcomesOf(run);
  const gone = expired(run, now);
  return {
    id: run.id,
    status: run.status === "done" ? "done" : run.status === "failed" ? "failed" : "running",
    failure: (run.failure as JobFailure | null) ?? null,
    score: run.status === "done" ? qaScore(outcomes) : null,
    criteria: outcomes.map((item) => ({ text: item.text, result: item.result, reason: item.reason, attempts: item.attempts, hasVideo: item.video && !gone, durationSec: item.durationSec, steps: item.steps })),
    recordingsExpired: gone,
    startedAt: run.createdAt.toISOString(),
    minutes: run.minutes,
  };
}

/** The latest QA run of a request, as stored. */
export async function latestQa(db: DbOrTx, requestId: string): Promise<QaRun | null> {
  const [run] = await db.select().from(qaRuns).where(eq(qaRuns.requestId, requestId)).orderBy(desc(qaRuns.createdAt)).limit(1);
  return run ?? null;
}

/** Ends a run that will bring back no report: every criterion is blocked, with the reason kept apart. */
export async function failQaRun(db: DbOrTx, run: QaRun, failure: JobFailure, now: Date): Promise<QaRun> {
  const [updated] = await db
    .update(qaRuns)
    .set({ status: "failed", failure, outcomes: blockedOutcomes(run.criteria, QA_REASONS.notRun) as unknown as Record<string, unknown>[], finishedAt: now })
    .where(and(eq(qaRuns.id, run.id), eq(qaRuns.status, "running")))
    .returning();
  return updated ?? run;
}

/**
 * Starts the QA workflow for the commit a request's preview is showing. The
 * run uses the Claude secret of the person who made the request. A run that
 * could not start is returned already failed.
 */
export async function startQaRun(
  db: Db,
  github: GitHub | null,
  input: {
    repo: Repo;
    request: { id: string; orgId: string; round: number; headSha: string | null; requesterId: string | null };
    sheet: { title: string; goal: string; criteria: readonly string[] };
    startedBy: string | null;
  },
  now = new Date(),
): Promise<{ run: QaRun; job: WorkflowJob }> {
  const criteria = input.sheet.criteria.slice(0, MAX_QA_CRITERIA);
  const minutes = qaMinutes(criteria.length);
  let limited = false;
  try {
    await consumeRate(db, `qaStart:${input.request.orgId}`, RATE_RULES.qaStart, now);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "rateLimited") throw error;
    limited = true;
  }
  const job = await startJob(
    db,
    limited ? null : github,
    {
      repo: input.repo,
      kind: QA_JOB,
      // Everything here is data for the test agent: the sheet a person confirmed and the notes an Admin left for testers.
      context: { title: input.sheet.title, goal: input.sheet.goal, criteria, notes: input.repo.qaNotes ?? null, minutes },
      requestedBy: input.startedBy,
      claudeUserId: input.request.requesterId,
      requestId: input.request.id,
      group: `req-${input.request.id}`,
    },
    now,
  );
  const [run] = await db
    .insert(qaRuns)
    .values({ orgId: input.request.orgId, requestId: input.request.id, jobId: job.id, round: input.request.round, headSha: input.request.headSha, criteria: [...criteria], minutes, createdAt: now })
    .returning();
  if (!run) throw new AppError("notFound");
  return { run: job.status === "failed" ? await failQaRun(db, run, (job.failure as JobFailure | null) ?? "notStarted", now) : run, job };
}

// ---- What the QA job may do, with its run token ---------------------------------------

async function qaOfJob(db: DbOrTx, jobId: string): Promise<{ job: WorkflowJob; repo: Repo; run: QaRun }> {
  const { job, repo } = await runningJob(db, jobId);
  if (job.kind !== QA_JOB || !job.requestId) throw new AppError("notFound");
  const [run] = await db
    .select()
    .from(qaRuns)
    .where(and(eq(qaRuns.jobId, job.id), eq(qaRuns.orgId, job.orgId)))
    .limit(1);
  if (!run || run.status !== "running") throw new AppError("notFound");
  // Only the latest run of a request counts: a newer commit, or a newer run, replaced this one.
  const latest = await latestQa(db, run.requestId);
  if (latest?.id !== run.id) throw new AppError("conflict");
  return { job, repo, run };
}

/** The job is about to start the browser: wake the preview, keep it awake for the whole test, hand a link that opens it once. */
export async function openQaPreview(db: Db, deps: { github: GitHub | null; sandbox: SandboxProvider | null }, jobId: string, now = new Date()): Promise<{ url: string }> {
  const { run } = await qaOfJob(db, jobId);
  if (!deps.sandbox) throw new AppError("notConfigured");
  const [preview] = await db
    .select()
    .from(previews)
    .where(and(eq(previews.requestId, run.requestId), eq(previews.orgId, run.orgId)))
    .orderBy(desc(previews.createdAt))
    .limit(1);
  if (!preview) throw new AppError("conflict");
  const url = await openPreviewForQa(db, { github: deps.github, sandbox: deps.sandbox }, preview, (run.minutes + 12) * 60_000, now);
  if (!url) throw new AppError("conflict");
  return { url };
}

/** A one-time link to upload the recording (or its still picture) of one criterion of this run. */
export async function qaUploadTicket(db: Db, storage: StorageProvider | null, jobId: string, input: { index: number; kind: "video" | "poster" }, now = new Date()): Promise<{ upload: UploadTicket }> {
  const { run } = await qaOfJob(db, jobId);
  if (!storage) throw new AppError("notConfigured");
  if (input.index >= run.criteria.length) throw new AppError("invalid");
  const upload = await storage.signUpload({
    key: qaKey({ orgId: run.orgId, requestId: run.requestId, runId: run.id, index: input.index, kind: input.kind }),
    contentType: input.kind === "video" ? "video/mp4" : "image/jpeg",
    maxBytes: input.kind === "video" ? MAX_VIDEO_BYTES : MAX_POSTER_BYTES,
    expiresAt: new Date(now.getTime() + 10 * 60_000),
    retentionDays: QA_RETENTION_DAYS,
  });
  return { upload };
}

/**
 * The job's report. It is shaped, cleaned, and compared with what is really
 * in our storage: a recording the report claims but we cannot find does not
 * exist, and a "passed" without its recording is not shown as passed.
 */
export async function storeQaReport(db: Db, storage: StorageProvider | null, jobId: string, body: unknown, now = new Date()): Promise<QaRun | null> {
  const { job, run } = await qaOfJob(db, jobId);
  const parsed = qaReportSchema.safeParse(body);
  if (!parsed.success) throw new AppError("invalid");
  const present = new Set<string>();
  if (storage) {
    for (const item of parsed.data.criteria) {
      if (item.index >= run.criteria.length) continue;
      for (const kind of ["video", "poster"] as const) {
        if (!item[kind]) continue;
        const found = await storage.head(qaKey({ orgId: run.orgId, requestId: run.requestId, runId: run.id, index: item.index, kind }));
        const limit = kind === "video" ? MAX_VIDEO_BYTES : MAX_POSTER_BYTES;
        if (found && found.size > 0 && found.size <= limit) present.add(`${item.index}:${kind}`);
      }
    }
  }
  const outcomes = settleReport(run.criteria, parsed.data, (index, kind) => present.has(`${index}:${kind}`));
  const [stored] = await db
    .update(qaRuns)
    .set({ status: "done", outcomes: outcomes as unknown as Record<string, unknown>[], finishedAt: now })
    .where(and(eq(qaRuns.id, run.id), eq(qaRuns.status, "running")))
    .returning();
  if (!stored) return null;
  await finishJob(db, job, { status: "done" }, now);
  return stored;
}

// ---- Watching -------------------------------------------------------------------------

export type QaMedia = { index: number; videoUrl: string; posterUrl: string | null };

/** Short-lived links to the recordings of one run. The caller has checked that the person may see the request. */
export async function qaMedia(storage: StorageProvider | null, run: QaRun, now = new Date()): Promise<QaMedia[]> {
  if (!storage || expired(run, now)) return [];
  const outcomes = outcomesOf(run);
  const key = (index: number, kind: "video" | "poster") => qaKey({ orgId: run.orgId, requestId: run.requestId, runId: run.id, index, kind });
  const wanted = outcomes.flatMap((item, index) => (item.video ? [key(index, "video"), ...(item.poster ? [key(index, "poster")] : [])] : []));
  const links = await storage.signReads(wanted, new Date(now.getTime() + 15 * 60_000));
  return outcomes.flatMap((item, index) => {
    const videoUrl = item.video ? links.get(key(index, "video")) : undefined;
    return videoUrl ? [{ index, videoUrl, posterUrl: (item.poster ? links.get(key(index, "poster")) : null) ?? null }] : [];
  });
}
