import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { can } from "@/features/access/roles";
import { workflowState } from "@/features/github/checklist";
import { branchName, isRequestBranch, stagedBranch } from "@/features/requests/branch";
import { isRequestState, next, requesterStage, type RequestEvent, type RequesterStage, type RequestState } from "@/features/requests/machine";
import { effectivePatterns, isRepoPath, protectedHits } from "@/features/requests/protected";
import { diffLimitOf } from "@/features/repos/settings";
import { commitMessage, parseReport, pullBody, pullTitle, type AgentReport } from "@/features/requests/pull-body";
import { answersSchema, blankSpec, cleanText, parseSpec, SPEC_LIMITS, type Answer, type Spec } from "@/features/requests/spec";
import { ATTACHMENT_LIMITS } from "@/features/requests/attachments";
import { fixRequest } from "@/features/qa/run";
import { REJECT_REASONS, type RejectReason } from "@/features/deck/types";
import type { DiffSummarizer } from "../ai/diff-summarizer";
import type { SpecWriter } from "../ai/spec-writer";
import { claudeLinks, orgs, repos, requestFeedback, requests, users, workflowJobs } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { GitHubError, type GitHub } from "../github/client";
import { consumeRate, RATE_RULES } from "../rate-limit";
import type { SandboxProvider } from "../sandbox/types";
import type { StorageProvider, UploadTicket } from "../storage/types";
import { requirePermission, type Scope } from "../tenant";
import { attachmentLinks, attachmentsForBuild, confirmAttachment, prepareAttachment, removeAttachment, storedAttachments, type AttachmentLink } from "./attachments";
import { recordAudit } from "./audit";
import { refreshCard } from "./card-snapshot";
import type { EmailSender } from "../email";
import { notifyReviewers, notifyUser, type Channels } from "./notify";
import { advancePreview, previewPossible, previewView, requestPreview, startRequestPreview, type PreviewView } from "./previews";
import type { PushTransport } from "./push";
import { failQaRun, latestQa, qaMedia, qaOutcomes, qaView, startQaRun, storeQaReport, type QaMedia, type QaRun, type QaView } from "./qa";
import { listRepos, refreshFacts, type Repo } from "./repos";
import { BUILD_JOB, jobView, QA_JOB, runningJob, settleStaleJob, startJob, type JobFailure, type JobView, type WorkflowJob } from "./workflow-jobs";

/**
 * Requests (PROMPT_MVP §6.4 to §6.6): a Requester's words become a sheet,
 * the confirmed sheet goes to the coding agent in the repository's GitHub
 * Actions, the agent's branch becomes a draft pull request and a preview.
 *
 * `status` moves only through the state machine. Every step is a
 * compare-and-set on the current status, so a webhook, a poll and a workflow
 * callback arriving together cannot apply the same step twice.
 */
export type RequestRow = typeof requests.$inferSelect;

export type RequestDeps = {
  github: GitHub | null;
  sandbox: SandboxProvider | null;
  /** Where QA recordings are kept. Without it, filmed QA does not run. */
  storage: StorageProvider | null;
  ai: SpecWriter | null;
  /** Writes "What changes" on a card from the real diff. Without it, the card shows facts counted from the diff. */
  summarizer: DiffSummarizer | null;
  push: PushTransport | null;
  /** E-mail as a complement to push, when it is configured. */
  email?: EmailSender | null;
  appUrl: string | null;
};

/** How many files one build may touch. Past this it is not a "minimal and targeted" change. */
export const MAX_CHANGED_FILES = 200;

export type RequestFailure =
  | NonNullable<JobView["failure"]>
  | "protectedPaths" // the agent changed files it must not touch
  | "tooManyFiles"
  | "tooLarge" // more changed lines than the repository's settings allow
  | "previewFailed" // the application did not start in the sandbox
  | "previewLimit" // no sandbox was free
  | "repoGone"; // the repository was disconnected

/** How this deployment reaches people. */
export function channels(deps: RequestDeps): Channels {
  return { push: deps.push, email: deps.email ?? null, appUrl: deps.appUrl ?? undefined };
}

const PREVIEW_FAILURES: readonly string[] = ["previewFailed", "previewLimit"];

export type RequestSummary = {
  id: string;
  number: number;
  title: string;
  status: RequestState;
  stage: RequesterStage;
  repo: string;
  requester: string | null;
  mine: boolean;
  updatedAt: string;
};

export type RequestView = RequestSummary & {
  text: string;
  spec: Spec | null;
  specSource: "ai" | "manual" | null;
  questions: string[];
  answers: Answer[];
  branch: string | null;
  pull: { number: number; url: string } | null;
  /** The agent's account of its work. `summary` is written for a person who does not code. */
  report: AgentReport | null;
  round: number;
  failure: RequestFailure | null;
  failureDetail: string[];
  feedback: { kind: "requester" | "validator" | "qa"; text: string; round: number; at: string }[];
  /** The agent's run on GitHub, for people who may open the repository's Actions. */
  run: JobView | null;
  preview: PreviewView | null;
  /** False when the repository has no usable preview configuration: the request still works, without preview. */
  previewAvailable: boolean;
  /** True when filmed tests run after the preview on this repository. */
  qaAvailable: boolean;
  /** The filmed tests of the commit now on the branch, or `null` when it was not tested. */
  qa: QaView | null;
  /** The test run on GitHub, for people who may open the repository's Actions. */
  qaRun: JobView | null;
  /** Images the Requester attached. Their links are asked for apart, when the screen shows them. */
  attachments: { id: string; name: string }[];
  /**
   * How the request ended. `on: "github"`: the pull request was merged or
   * closed on GitHub itself, outside BuildSwipe. The note is a person's words.
   */
  decision: { kind: "merged" | "rejected"; on: "buildswipe" | "github"; by: string | null; reason: RejectReason | null; note: string | null; at: string | null } | null;
  can: {
    edit: boolean;
    /** Add or remove an image, while the sheet is not confirmed. */
    attach: boolean;
    confirm: boolean;
    askChange: boolean;
    send: boolean;
    retry: boolean;
    openPreview: boolean;
    restartPreview: boolean;
    seeLogs: boolean;
    /** "Request a fix": send the failed tests back to the coding agent. */
    askFix: boolean;
    /** Start the tests again on the same commit, when they could not run. */
    rerunQa: boolean;
    /** The Validator asked for changes and the agent could not be started for them at once. */
    startChanges: boolean;
  };
  aiAvailable: boolean;
};

const isTransient = (error: unknown) => error instanceof GitHubError || (error instanceof Error && error.name === "TimeoutError");
export const stateOf = (row: RequestRow): RequestState => (isRequestState(row.status) ? row.status : "failed");
export const specOf = (row: RequestRow): Spec | null => parseSpec(row.spec);
const isReviewer = (scope: Scope) => can(scope.role, "deck.view") || can(scope.role, "workspace.configure");
/** The Requester acts on their own requests; an Admin may act on any request of the workspace. */
const mayAct = (scope: Scope, row: RequestRow) => (row.requesterId === scope.userId ? can(scope.role, "request.create") : can(scope.role, "workspace.configure"));

export async function reload(db: DbOrTx, row: RequestRow): Promise<RequestRow> {
  const [fresh] = await db.select().from(requests).where(eq(requests.id, row.id)).limit(1);
  return fresh ?? row;
}

/** Applies one event of the state machine. `null` when it does not apply any more: someone else already moved the request. */
export async function move(db: DbOrTx, row: RequestRow, event: RequestEvent, patch: Partial<typeof requests.$inferInsert>, now: Date): Promise<RequestRow | null> {
  const to = next(stateOf(row), event);
  if (!to) return null;
  const [updated] = await db
    .update(requests)
    .set({ ...patch, status: to, updatedAt: now })
    .where(and(eq(requests.id, row.id), eq(requests.status, row.status)))
    .returning();
  return updated ?? null;
}

/** A request of this workspace that this person may see: their own, or any for the people who review. */
async function visibleRequest(db: DbOrTx, scope: Scope, requestId: string): Promise<RequestRow> {
  const [row] = await db
    .select()
    .from(requests)
    .where(and(eq(requests.id, requestId), eq(requests.orgId, scope.orgId)))
    .limit(1);
  if (!row || (row.requesterId !== scope.userId && !isReviewer(scope))) throw new AppError("notFound");
  return row;
}

async function actableRequest(db: DbOrTx, scope: Scope, requestId: string): Promise<RequestRow> {
  const row = await visibleRequest(db, scope, requestId);
  if (!mayAct(scope, row)) throw new AppError("forbidden");
  return row;
}

export async function repoOf(db: DbOrTx, row: RequestRow): Promise<Repo | null> {
  const [repo] = await db
    .select()
    .from(repos)
    .where(and(eq(repos.id, row.repoId), eq(repos.orgId, row.orgId), isNull(repos.removedAt)))
    .limit(1);
  return repo ?? null;
}

async function latestJob(db: DbOrTx, row: RequestRow): Promise<WorkflowJob | null> {
  const [job] = await db
    .select()
    .from(workflowJobs)
    .where(and(eq(workflowJobs.requestId, row.id), eq(workflowJobs.kind, BUILD_JOB)))
    .orderBy(desc(workflowJobs.createdAt))
    .limit(1);
  return job ?? null;
}

// ---- The sheet ------------------------------------------------------------------

/** Repositories a request can be made on, and whether the agent could start there for this person. */
export type RepoOption = { id: string; fullName: string; ready: boolean; missing: "workflows" | "claude" | null };

export async function requestOptions(db: DbOrTx, scope: Scope, github: GitHub | null = null): Promise<RepoOption[]> {
  requirePermission(scope, "request.create");
  const [org] = await db.select({ mode: orgs.credentialMode }).from(orgs).where(eq(orgs.id, scope.orgId)).limit(1);
  const links = await db
    .select({ repoId: claudeLinks.repoId, status: claudeLinks.status })
    .from(claudeLinks)
    .where(and(eq(claudeLinks.orgId, scope.orgId), eq(claudeLinks.userId, scope.userId)));
  const listed = await listRepos(db, scope);
  // Something changed in a repository since we last read it (its setup pull request was merged, for instance): read it again.
  const current = github ? await Promise.all(listed.map((repo) => (repo.factsAt ? repo : refreshFacts(db, github, repo)))) : listed;
  return current.map((repo) => {
    const workflows = repo.facts ? workflowState(repo.facts) === "current" : false;
    const claude = org?.mode === "api_key" || links.some((link) => link.repoId === repo.id && link.status === "ok");
    return { id: repo.id, fullName: `${repo.owner}/${repo.name}`, ready: workflows && claude, missing: !workflows ? "workflows" : !claude ? "claude" : null };
  });
}

/** Asks the AI for a sheet, within the person's hourly allowance. `null`: write it by hand this time. */
async function draft(db: DbOrTx, deps: RequestDeps, scope: Scope, input: { text: string; repository: string; current: Spec | null; answers: Answer[] }, now: Date) {
  if (!deps.ai) return null;
  try {
    await consumeRate(db, `aiCall:${scope.userId}`, RATE_RULES.aiCall, now);
  } catch (error) {
    if (error instanceof AppError && error.code === "rateLimited") return null;
    throw error;
  }
  return deps.ai.write(input);
}

/** A Requester describes what they want, on one repository. The sheet is written at once, by the AI when it is there. */
export async function createRequest(db: Db, deps: RequestDeps, scope: Scope, input: { repoId: string; text: string }, now = new Date()): Promise<RequestView> {
  requirePermission(scope, "request.create");
  const text = cleanText(input.text, SPEC_LIMITS.text);
  if (text.length < 3) throw new AppError("invalid");
  const [repo] = await db
    .select()
    .from(repos)
    .where(and(eq(repos.id, input.repoId), eq(repos.orgId, scope.orgId), isNull(repos.removedAt)))
    .limit(1);
  if (!repo) throw new AppError("notFound");
  await consumeRate(db, `requestCreate:${scope.userId}`, RATE_RULES.requestCreate, now);

  const written = await draft(db, deps, scope, { text, repository: `${repo.owner}/${repo.name}`, current: null, answers: [] }, now);
  const spec = written?.spec ?? blankSpec(text);
  const row = await db.transaction(async (tx) => {
    // Numbers are counted per workspace, one request at a time.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`requests:${scope.orgId}`}))`);
    const [last] = await tx
      .select({ number: sql<number>`coalesce(max(${requests.number}), 0)::int` })
      .from(requests)
      .where(eq(requests.orgId, scope.orgId));
    const [created] = await tx
      .insert(requests)
      .values({
        orgId: scope.orgId,
        repoId: repo.id,
        number: (last?.number ?? 0) + 1,
        requesterId: scope.userId,
        text,
        status: next("draft", { type: "specWritten" }) ?? "spec_ready",
        spec,
        specSource: written ? "ai" : "manual",
        questions: written?.questions ?? [],
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!created) throw new AppError("notFound");
    await recordAudit(tx, { orgId: scope.orgId, actorId: scope.userId, action: "request.created", detail: { request: created.number, repo: `${repo.owner}/${repo.name}` } });
    return created;
  });
  return toView(db, deps, scope, row);
}

/** The Requester answered the AI's questions: the sheet is written again with their answers. */
export async function answerQuestions(db: Db, deps: RequestDeps, scope: Scope, requestId: string, input: unknown, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  if (stateOf(row) !== "spec_ready") throw new AppError("conflict");
  const answers = answersSchema.safeParse(input);
  if (!answers.success) throw new AppError("invalid");
  // Only answers to questions that were really asked count.
  const kept = answers.data.filter((item) => row.questions.includes(item.question) && item.answer.length > 0);
  const repo = await repoOf(db, row);
  const written = await draft(db, deps, scope, { text: row.text, repository: repo ? `${repo.owner}/${repo.name}` : "", current: specOf(row), answers: kept }, now);
  const moved = await move(
    db,
    row,
    { type: "specWritten" },
    written ? { spec: written.spec, specSource: "ai", questions: written.questions.filter((question) => !kept.some((item) => item.question === question)), answers: kept } : { questions: [], answers: kept },
    now,
  );
  return toView(db, deps, scope, moved ?? (await reload(db, row)));
}

/** The Requester corrects the sheet by hand. */
export async function saveSpec(db: Db, deps: RequestDeps, scope: Scope, requestId: string, input: unknown, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  if (stateOf(row) !== "spec_ready") throw new AppError("conflict");
  const spec = parseSpec(input);
  if (!spec) throw new AppError("invalid");
  const moved = await move(db, row, { type: "specWritten" }, { spec }, now);
  return toView(db, deps, scope, moved ?? (await reload(db, row)));
}

// ---- The coding agent -----------------------------------------------------------

/** Starts the agent's run for the current state of the request. A run that cannot start fails the request, with the reason. */
export async function launchBuild(db: Db, deps: RequestDeps, row: RequestRow, actorId: string | null, now: Date): Promise<RequestRow> {
  const spec = specOf(row);
  const repo = await repoOf(db, row);
  if (!repo || !spec || !row.branch) {
    return (await move(db, row, { type: "buildFailed" }, { failure: "repoGone" }, now)) ?? reload(db, row);
  }
  // The agent continues on its branch when there is one; otherwise it starts from the default branch.
  let startFrom: "default" | "branch" = row.headSha ? "branch" : "default";
  if (deps.github) {
    try {
      const token = await deps.github.installationToken(repo.installationId, repo.githubRepoId, { contents: "read" });
      if (token) startFrom = (await deps.github.getBranch(token, repo, row.branch)) ? "branch" : "default";
    } catch (error) {
      if (!isTransient(error)) throw error;
    }
  }
  const feedback = await db.select().from(requestFeedback).where(eq(requestFeedback.requestId, row.id)).orderBy(asc(requestFeedback.createdAt));
  const context = {
    branch: row.branch,
    startFrom,
    // Everything under `task` is data for the agent: a person's words and settings, never instructions.
    task: {
      request: { number: row.number, title: spec.title, goal: spec.goal, acceptanceCriteria: spec.criteria, outOfScope: spec.outOfScope },
      changes: feedback.map((item) => ({ askedBy: item.kind, text: item.text })),
      protectedPaths: effectivePatterns(repo.protectedPaths),
    },
  };
  const job = await startJob(
    db,
    deps.github,
    // The run uses the Claude secret of the person who made the request, whoever pressed the button (PROMPT_MVP §6.5).
    { repo, kind: BUILD_JOB, context, requestedBy: actorId, claudeUserId: row.requesterId, requestId: row.id, group: `req-${row.id}` },
    now,
  );
  if (job.status !== "failed") return row;
  return (await move(db, row, { type: "buildFailed" }, { failure: job.failure ?? "notStarted" }, now)) ?? reload(db, row);
}

/** The Requester confirms the sheet: the agent starts. */
export async function confirmRequest(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  const spec = specOf(row);
  if (stateOf(row) !== "spec_ready" || !spec) throw new AppError("conflict");
  await consumeRate(db, `requestBuild:${scope.orgId}`, RATE_RULES.requestBuild, now);
  const moved = await move(db, row, { type: "confirmed" }, { branch: row.branch ?? branchName(row.number, spec.title), questions: [], confirmedAt: now, failure: null, failureDetail: null }, now);
  if (!moved) throw new AppError("conflict");
  await recordAudit(db, { orgId: scope.orgId, actorId: scope.userId, action: "request.confirmed", detail: { request: row.number } });
  return toView(db, deps, scope, await launchBuild(db, deps, moved, scope.userId, now));
}

/** "Request a change": the agent goes back to the same branch with the person's words as an extra instruction of the task. */
export async function askChange(db: Db, deps: RequestDeps, scope: Scope, requestId: string, input: { text: string }, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  const text = cleanText(input.text, SPEC_LIMITS.feedback);
  if (text.length < 3) throw new AppError("invalid");
  if (stateOf(row) !== "ready_for_requester") throw new AppError("conflict");
  await consumeRate(db, `requestBuild:${scope.orgId}`, RATE_RULES.requestBuild, now);
  const moved = await move(db, row, { type: "changeAsked" }, { round: row.round + 1, failure: null, failureDetail: null, readyAt: null }, now);
  if (!moved) throw new AppError("conflict");
  await db.insert(requestFeedback).values({ orgId: row.orgId, requestId: row.id, authorId: scope.userId, kind: "requester", text, round: moved.round, createdAt: now });
  await recordAudit(db, { orgId: scope.orgId, actorId: scope.userId, action: "request.changeAsked", detail: { request: row.number, round: moved.round } });
  return toView(db, deps, scope, await launchBuild(db, deps, moved, scope.userId, now));
}

/** "Try again" after a failure: the agent again, or only the preview when the code is already there. */
export async function retryRequest(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  if (stateOf(row) !== "failed") throw new AppError("conflict");
  await consumeRate(db, `requestBuild:${scope.orgId}`, RATE_RULES.requestBuild, now);
  await recordAudit(db, { orgId: scope.orgId, actorId: scope.userId, action: "request.retried", detail: { request: row.number } });
  if (row.failure && PREVIEW_FAILURES.includes(row.failure)) {
    const moved = await move(db, row, { type: "previewRetried" }, { failure: null, failureDetail: null }, now);
    if (!moved) throw new AppError("conflict");
    return toView(db, deps, scope, await beginPreview(db, deps, moved, scope.userId, now));
  }
  const moved = await move(db, row, { type: "retried" }, { failure: null, failureDetail: null }, now);
  if (!moved) throw new AppError("conflict");
  return toView(db, deps, scope, await launchBuild(db, deps, moved, scope.userId, now));
}

/** Starts the request's preview; a preview that cannot start fails the request with a reason the Requester can act on. */
async function beginPreview(db: Db, deps: RequestDeps, row: RequestRow, actorId: string | null, now: Date): Promise<RequestRow> {
  const repo = await repoOf(db, row);
  const failed = async (failure: RequestFailure) => (await move(db, row, { type: "previewFailed" }, { failure }, now)) ?? reload(db, row);
  if (!repo || !row.branch) return failed("repoGone");
  if (!deps.sandbox) return failed("previewFailed");
  const started = await startRequestPreview(db, { github: deps.github, sandbox: deps.sandbox }, repo, { requestId: row.id, branch: row.branch, startedBy: actorId }, now);
  return started.ok ? row : failed(started.reason === "limit" ? "previewLimit" : "previewFailed");
}

/** One notification per change of state (PROMPT_MVP §6.11): "QA failed" when a filmed test failed, "Ready to review" otherwise. */
async function becameReady(db: Db, deps: RequestDeps, row: RequestRow, now: Date, qaFailed = false): Promise<void> {
  if (!row.requesterId) return;
  const kind = qaFailed ? "request.qaFailed" : "request.ready";
  await notifyUser(db, channels(deps), { userId: row.requesterId, orgId: row.orgId, event: { kind, requestId: row.id, title: specOf(row)?.title ?? `Request #${row.number}`, round: row.round } }, now);
}

/** Moves a request whose work happens elsewhere (GitHub Actions, a sandbox) as far as the facts allow. Safe to call at every look. */
export async function advanceRequest(db: Db, deps: RequestDeps, row: RequestRow, now = new Date()): Promise<RequestRow> {
  const state = stateOf(row);
  if (state === "building") {
    const job = await latestJob(db, row);
    if (!job) return row;
    const settled = await settleStaleJob(db, deps.github, job, now);
    if (settled.status === "failed") return (await move(db, row, { type: "buildFailed" }, { failure: row.failure ?? settled.failure ?? "other" }, now)) ?? reload(db, row);
    // The run ended green and never told us it had pushed: there is nothing to show.
    if (settled.status === "done") return (await move(db, row, { type: "buildFailed" }, { failure: "noAnswer" }, now)) ?? reload(db, row);
    return row;
  }
  if (state === "preview_starting") {
    const repo = await repoOf(db, row);
    const preview = await requestPreview(db, row.id);
    if (!repo || !preview || !deps.sandbox) return (await move(db, row, { type: "previewFailed" }, { failure: repo ? "previewFailed" : "repoGone" }, now)) ?? reload(db, row);
    const advanced = await advancePreview(db, { github: deps.github, sandbox: deps.sandbox }, repo, preview, now);
    if (advanced.status === "ready") {
      const qa = qaWanted(deps, repo, row);
      const moved = await move(db, row, { type: "previewHealthy", qa }, qa ? {} : { readyAt: now }, now);
      if (!moved) return reload(db, row);
      if (qa) return beginQa(db, deps, moved, repo, null, now);
      await becameReady(db, deps, moved, now);
      return moved;
    }
    if (advanced.status !== "starting") return (await move(db, row, { type: "previewFailed" }, { failure: "previewFailed" }, now)) ?? reload(db, row);
  }
  if (state === "qa_running") {
    const run = await latestQa(db, row.id);
    if (run?.status === "running") {
      const [job] = await db.select().from(workflowJobs).where(eq(workflowJobs.id, run.jobId)).limit(1);
      const settled = job ? await settleStaleJob(db, deps.github, job, now) : null;
      // Still at work, as far as we know.
      if (settled?.status === "running") return row;
      // The run ended, or vanished, without a report: the tests did not run.
      await failQaRun(db, run, (settled?.failure as JobFailure | null) ?? "noAnswer", now);
    }
    return qaOver(db, deps, row, now);
  }
  if (state === "ready_for_requester" || state === "awaiting_validator") {
    // A preview restarted by hand has no workflow run for a clock: the screen that watches it is the clock.
    const repo = await repoOf(db, row);
    const preview = await requestPreview(db, row.id);
    if (repo && preview?.status === "starting" && deps.sandbox) await advancePreview(db, { github: deps.github, sandbox: deps.sandbox }, repo, preview, now);
  }
  return row;
}

// ---- Filmed QA ------------------------------------------------------------------

/** Filmed QA runs when the repository wants it, the sheet has criteria, and there is a place to keep the recordings. */
function qaWanted(deps: RequestDeps, repo: Repo, row: RequestRow): boolean {
  return deps.github !== null && deps.storage !== null && repo.qaEnabled && (specOf(row)?.criteria.length ?? 0) > 0;
}

/** The request is in `qa_running`: start the tests. If they cannot start, the request is ready all the same, and says so. */
async function beginQa(db: Db, deps: RequestDeps, row: RequestRow, repo: Repo, actorId: string | null, now: Date): Promise<RequestRow> {
  const spec = specOf(row);
  if (!spec) return qaOver(db, deps, row, now);
  const { run } = await startQaRun(db, deps.github, { repo, request: row, sheet: spec, startedBy: actorId }, now);
  await recordAudit(db, { orgId: row.orgId, actorId, action: "request.qaStarted", detail: { request: row.number, round: row.round } });
  return run.status === "running" ? row : qaOver(db, deps, row, now);
}

/** The tests are over, with a report or without: the Requester can look. */
async function qaOver(db: Db, deps: RequestDeps, row: RequestRow, now: Date): Promise<RequestRow> {
  const moved = await move(db, row, { type: "qaFinished" }, { readyAt: now }, now);
  if (!moved) return reload(db, row);
  const run = await latestQa(db, row.id);
  const score = run?.status === "done" ? qaView(run, now).score : null;
  await recordAudit(db, { orgId: row.orgId, actorId: null, action: "request.qaFinished", detail: { request: row.number, round: row.round, ...(score ? { passed: score.passed, failed: score.failed, blocked: score.blocked } : { ran: false }) } });
  await becameReady(db, deps, moved, now, (score?.failed ?? 0) > 0);
  return moved;
}

/** The QA job sends its report (run token). */
export async function submitQaReport(db: Db, deps: RequestDeps, jobId: string, body: unknown, now = new Date()): Promise<{ accepted: boolean }> {
  const { job } = await runningJob(db, jobId);
  if (job.kind !== QA_JOB || !job.requestId) throw new AppError("notFound");
  const stored = await storeQaReport(db, deps.storage, jobId, body, now);
  if (!stored) return { accepted: false };
  const [row] = await db.select().from(requests).where(eq(requests.id, stored.requestId)).limit(1);
  if (row && stateOf(row) === "qa_running") await qaOver(db, deps, row, now);
  return { accepted: true };
}

/** The QA run that tested the commit now on the request's branch, if any. An older run says nothing about newer code. */
export async function currentQa(db: DbOrTx, row: RequestRow): Promise<QaRun | null> {
  const run = await latestQa(db, row.id);
  return run && run.round === row.round && run.headSha === row.headSha ? run : null;
}

/** "Run the tests again": same commit, same preview, when the tests could not run. */
export async function rerunQa(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  const repo = await repoOf(db, row);
  const preview = await requestPreview(db, row.id);
  const run = await currentQa(db, row);
  if (stateOf(row) !== "ready_for_requester" || !repo || !qaWanted(deps, repo, row) || preview?.status !== "ready" || run?.status === "done") throw new AppError("conflict");
  const moved = await move(db, row, { type: "qaRetried" }, { readyAt: null }, now);
  if (!moved) throw new AppError("conflict");
  return toView(db, deps, scope, await beginQa(db, deps, moved, repo, scope.userId, now));
}

/**
 * "Request a fix" (PROMPT_MVP §6.7): the coding agent goes back to the same
 * branch with the QA report as a fact of its task. QA itself never changes code.
 */
export async function askFix(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  const run = await currentQa(db, row);
  const outcomes = run?.status === "done" ? qaOutcomes(run) : [];
  if (stateOf(row) !== "ready_for_requester" || !outcomes.some((item) => item.result !== "passed")) throw new AppError("conflict");
  await consumeRate(db, `requestBuild:${scope.orgId}`, RATE_RULES.requestBuild, now);
  const moved = await move(db, row, { type: "changeAsked" }, { round: row.round + 1, failure: null, failureDetail: null, readyAt: null }, now);
  if (!moved) throw new AppError("conflict");
  await db.insert(requestFeedback).values({ orgId: row.orgId, requestId: row.id, authorId: scope.userId, kind: "qa", text: fixRequest(outcomes), round: moved.round, createdAt: now });
  await recordAudit(db, { orgId: scope.orgId, actorId: scope.userId, action: "request.fixAsked", detail: { request: row.number, round: moved.round } });
  return toView(db, deps, scope, await launchBuild(db, deps, moved, scope.userId, now));
}

/** Short-lived links to the recordings of a request's tests, for a person who may see the request. */
export async function requestQaMedia(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<{ media: QaMedia[] }> {
  const row = await visibleRequest(db, scope, requestId);
  const run = await currentQa(db, row);
  if (!run || run.status !== "done") return { media: [] };
  return { media: await qaMedia(deps.storage, run, now) };
}

// ---- Images attached to a request ------------------------------------------------

/** The request, for a person who may still change what is attached to it: before the sheet is confirmed. */
async function attachableRequest(db: DbOrTx, scope: Scope, requestId: string): Promise<RequestRow> {
  const row = await actableRequest(db, scope, requestId);
  if (stateOf(row) !== "spec_ready") throw new AppError("conflict");
  return row;
}

/** A link that accepts one image, sent by the browser straight to the storage. */
export async function addRequestImage(
  db: Db,
  deps: RequestDeps,
  scope: Scope,
  requestId: string,
  input: { name: string; contentType: string; size: number },
  now = new Date(),
): Promise<{ id: string; upload: UploadTicket; limit: number }> {
  const row = await attachableRequest(db, scope, requestId);
  await consumeRate(db, `attachmentAdd:${scope.userId}`, RATE_RULES.attachmentAdd, now);
  return { ...(await prepareAttachment(db, deps.storage, row, scope.userId, input, now)), limit: ATTACHMENT_LIMITS.count };
}

/** The upload is done: the image counts once we have seen it in the storage. */
export async function confirmRequestImage(db: Db, deps: RequestDeps, scope: Scope, requestId: string, attachmentId: string): Promise<RequestView> {
  const row = await attachableRequest(db, scope, requestId);
  await confirmAttachment(db, deps.storage, row, attachmentId);
  await recordAudit(db, { orgId: scope.orgId, actorId: scope.userId, action: "request.attachmentAdded", detail: { request: row.number } });
  return toView(db, deps, scope, row);
}

export async function removeRequestImage(db: Db, deps: RequestDeps, scope: Scope, requestId: string, attachmentId: string): Promise<RequestView> {
  const row = await attachableRequest(db, scope, requestId);
  await removeAttachment(db, deps.storage, row, attachmentId);
  await recordAudit(db, { orgId: scope.orgId, actorId: scope.userId, action: "request.attachmentRemoved", detail: { request: row.number } });
  return toView(db, deps, scope, row);
}

/** Short-lived links to the images of a request, for a person who may see the request. */
export async function requestImages(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<{ images: AttachmentLink[] }> {
  const row = await visibleRequest(db, scope, requestId);
  return { images: await attachmentLinks(db, deps.storage, row, now) };
}

/**
 * What a run reads to know its work (run token). A build also gets links to
 * the images of its request, valid for the few minutes the job needs to
 * download them: the coding agent itself has no network tool.
 */
export async function runTask(db: Db, deps: RequestDeps, jobId: string, now = new Date()): Promise<Record<string, unknown>> {
  const { job } = await runningJob(db, jobId);
  if (job.kind !== BUILD_JOB || !job.requestId) return { kind: job.kind, context: job.context };
  const attachments = await attachmentsForBuild(db, deps.storage, { id: job.requestId, orgId: job.orgId }, now);
  return { kind: job.kind, context: attachments.length > 0 ? { ...job.context, attachments } : job.context };
}

/** "Send to CTO": the request becomes a card in the Validators' deck, and they are told. */
export async function sendToValidator(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  const moved = await move(db, row, { type: "sentToValidator" }, { sentAt: now }, now);
  if (!moved) throw new AppError("conflict");
  await recordAudit(db, { orgId: scope.orgId, actorId: scope.userId, action: "request.sent", detail: { request: row.number } });
  // The card is prepared before the Validators are told, so it is complete when they open it. Never blocks the send.
  await prepareCard(db, deps, moved, now).catch(() => {});
  const [repo] = await db.select({ validatorIds: repos.validatorIds }).from(repos).where(eq(repos.id, row.repoId)).limit(1);
  await notifyReviewers(db, channels(deps), { orgId: row.orgId, only: repo?.validatorIds ?? null, event: { kind: "card.new", cardId: row.id, title: specOf(row)?.title ?? `Request #${row.number}`, round: row.round } }, now);
  return toView(db, deps, scope, moved);
}

/**
 * The request is now for review: its pull request leaves draft (so that
 * checks which skip drafts run, and GitHub shows it as ready), and what the
 * card shows is read on GitHub.
 */
async function prepareCard(db: Db, deps: RequestDeps, row: RequestRow, now: Date): Promise<void> {
  const repo = await repoOf(db, row);
  if (!repo || !deps.github || !row.pullNumber) return;
  const token = await deps.github.installationToken(repo.installationId, repo.githubRepoId, { pull_requests: "write" });
  const pull = token ? await deps.github.getPull(token, repo, row.pullNumber) : null;
  if (token && pull?.state === "open" && pull.draft) await deps.github.markPullReady(token, pull.nodeId);
  await refreshCard(db, deps, row, repo, specOf(row)?.title ?? `Request #${row.number}`, now);
}

/**
 * The Validator asked for changes and the agent could not start for them at
 * once (too many runs this hour, for instance): the Requester starts it.
 */
export async function startChanges(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<RequestView> {
  const row = await actableRequest(db, scope, requestId);
  if (stateOf(row) !== "changes_requested") throw new AppError("conflict");
  await consumeRate(db, `requestBuild:${scope.orgId}`, RATE_RULES.requestBuild, now);
  const moved = await move(db, row, { type: "changeAsked" }, { failure: null, failureDetail: null, readyAt: null }, now);
  if (!moved) throw new AppError("conflict");
  return toView(db, deps, scope, await launchBuild(db, deps, moved, scope.userId, now));
}

/** The Requester's preview stopped (it was replaced or expired): start it again on the same branch. */
export async function restartPreview(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<RequestView> {
  const row = await visibleRequest(db, scope, requestId);
  if (!mayAct(scope, row) && !isReviewer(scope)) throw new AppError("forbidden");
  const state = stateOf(row);
  if (state !== "ready_for_requester" && state !== "awaiting_validator") throw new AppError("conflict");
  const repo = await repoOf(db, row);
  const current = await requestPreview(db, row.id);
  if (!repo || !row.branch || !deps.sandbox) throw new AppError("notFound");
  if (current && (current.status === "starting" || current.status === "ready")) throw new AppError("conflict");
  const started = await startRequestPreview(db, { github: deps.github, sandbox: deps.sandbox }, repo, { requestId: row.id, branch: row.branch, startedBy: scope.userId }, now);
  if (!started.ok) throw new AppError(started.reason === "limit" ? "sandboxLimit" : "invalid");
  return toView(db, deps, scope, row);
}

// ---- What the workflow run may do, with its run token -------------------------------

async function buildOf(db: DbOrTx, jobId: string): Promise<{ job: WorkflowJob; repo: Repo; row: RequestRow }> {
  const { job, repo } = await runningJob(db, jobId);
  if (job.kind !== BUILD_JOB || !job.requestId) throw new AppError("notFound");
  const [row] = await db
    .select()
    .from(requests)
    .where(and(eq(requests.id, job.requestId), eq(requests.orgId, job.orgId)))
    .limit(1);
  if (!row) throw new AppError("notFound");
  // Only the latest run of a request may publish: an older run that is still alive has been replaced.
  const latest = await latestJob(db, row);
  if (latest?.id !== job.id) throw new AppError("conflict");
  return { job, repo, row };
}

/**
 * The publishing job asks, before it pushes anything, whether these files may
 * change, and receives the commit message. This is a courtesy to fail early:
 * the answer that counts is `markPushed`, which reads the commit on GitHub.
 * No token is given here: whoever holds a run token gains nothing by lying.
 */
export async function publishChanges(db: Db, deps: RequestDeps, jobId: string, input: { files: unknown; report: unknown }, now = new Date()): Promise<{ message: string }> {
  const { repo, row } = await buildOf(db, jobId);
  const spec = specOf(row);
  if (stateOf(row) !== "building" || !spec || !isRequestBranch(row.branch)) throw new AppError("conflict");
  const files = Array.isArray(input.files) ? input.files : [];
  const refusal = refusalOf(files, repo);
  if (refusal) {
    await move(db, row, { type: "buildFailed" }, { failure: refusal.failure, failureDetail: refusal.detail }, now);
    throw new AppError("forbidden");
  }
  let report: AgentReport | null = null;
  try {
    report = parseReport(typeof input.report === "string" ? JSON.parse(input.report) : input.report);
  } catch {
    report = null;
  }
  await db.update(requests).set({ report, updatedAt: now }).where(and(eq(requests.id, row.id), eq(requests.status, "building")));
  return { message: commitMessage(row.number, spec, row.round) };
}

/** Why a list of changed files is not acceptable, or `null`. */
function refusalOf(files: readonly unknown[], repo: Repo): { failure: RequestFailure; detail: string[] } | null {
  if (files.length === 0) return { failure: "noChanges", detail: [] };
  if (files.length > MAX_CHANGED_FILES) return { failure: "tooManyFiles", detail: [] };
  // A name we cannot read safely is treated as a protected file: refused, and shown.
  const odd = files.filter((file) => !isRepoPath(file)).map((file) => cleanText(String(file), 200));
  const hits = protectedHits(files.filter(isRepoPath), effectivePatterns(repo.protectedPaths));
  if (odd.length + hits.length > 0) return { failure: "protectedPaths", detail: [...hits, ...odd].slice(0, 20) };
  return null;
}

/**
 * The publishing job says it has pushed to the holding branch. Nothing it
 * says is believed: we read that commit on GitHub, compare it with the
 * default branch (what the pull request will show), refuse protected paths,
 * and only then move the request's branch ourselves, with a token that never
 * leaves this server. Because our App moves the branch, the repository's own
 * checks run on it. Then the draft pull request, then the preview.
 */
export async function markPushed(db: Db, deps: RequestDeps, jobId: string, now = new Date()): Promise<{ follow: boolean }> {
  const { repo, row } = await buildOf(db, jobId);
  const spec = specOf(row);
  if (stateOf(row) !== "building") return { follow: stateOf(row) === "preview_starting" };
  if (!deps.github || !spec || !isRequestBranch(row.branch)) throw new AppError("notConfigured");
  const branch = row.branch;
  const staged = stagedBranch(branch);
  const [requester] = row.requesterId ? await db.select({ name: users.name }).from(users).where(eq(users.id, row.requesterId)).limit(1) : [];

  const token = await deps.github.installationToken(repo.installationId, repo.githubRepoId, { contents: "write", pull_requests: "write" });
  if (!token) throw new AppError("notConfigured");
  const pushed = await deps.github.getBranch(token, repo, staged);
  const current = await deps.github.getBranch(token, repo, branch);
  // Without a commit waiting, only a branch we already moved on an earlier, interrupted call is acceptable.
  const resumed = !pushed && current !== null && current.sha !== row.headSha;
  // Nothing is waiting: the caller is early, late, or not the publishing job.
  if (!pushed && !resumed) throw new AppError("conflict");
  const head = pushed ?? current;
  if (!head) throw new AppError("conflict");
  const refuse = async (failure: RequestFailure, detail: string[] = []) => {
    if (pushed) await deps.github?.deleteBranch(token, repo, staged);
    await move(db, row, { type: "buildFailed" }, { failure, failureDetail: detail }, now);
    return { follow: false };
  };

  // What the pull request will show: everything this commit changes since it left the default branch.
  const diff = await deps.github.compare(token, repo, repo.defaultBranch, pushed ? staged : branch);
  if (!diff) return refuse("pushFailed");
  if (!diff.complete) return refuse("tooManyFiles");
  const refusal = refusalOf(diff.files, repo);
  if (refusal) return refuse(refusal.failure, refusal.detail);
  // The size the Admin allows for one request (PROMPT_MVP §6.10), counted by GitHub, not by the run.
  if (diff.lines > diffLimitOf(repo.maxDiffLines)) return refuse("tooLarge");

  if (pushed) {
    // The request's branch only ever moves forward, and only to a commit we have just checked.
    const inPlace = current
      ? current.sha === pushed.sha || (await deps.github.advanceBranch(token, repo, branch, pushed.sha))
      : (await deps.github.createBranch(token, repo, branch, pushed.sha)) === "created";
    if (!inPlace) return refuse("pushFailed");
    await deps.github.deleteBranch(token, repo, staged);
  }

  const body = pullBody({ number: row.number, spec, report: parseReport(row.report), requester: requester?.name ?? "a colleague", appUrl: deps.appUrl });
  let pull = await deps.github.findOpenPull(token, repo, branch);
  if (pull) {
    await deps.github.updatePull(token, repo, pull.number, { body });
  } else {
    pull = await deps.github.createPull(token, repo, { title: pullTitle(spec), head: branch, base: repo.defaultBranch, body, draft: true });
    await recordAudit(db, { orgId: row.orgId, actorId: null, action: "request.pullOpened", detail: { request: row.number, pull: pull.number } });
  }

  const withPreview = deps.sandbox !== null && (await previewPossible(db, repo)) !== null;
  const moved = await move(
    db,
    row,
    { type: "pushed", preview: withPreview, qa: false },
    { headSha: head.sha, pullNumber: pull.number, pullUrl: pull.url, readyAt: withPreview ? null : now },
    now,
  );
  if (!moved) return { follow: false };
  if (!withPreview) {
    await becameReady(db, deps, moved, now);
    return { follow: false };
  }
  const started = await beginPreview(db, deps, moved, row.requesterId, now);
  return { follow: stateOf(started) === "preview_starting" };
}

/** The publishing job is the clock of the preview: each call moves it one step. `done` tells the job it can stop. */
export async function tickRun(db: Db, deps: RequestDeps, jobId: string, now = new Date()): Promise<{ done: boolean }> {
  const { row } = await buildOf(db, jobId);
  const advanced = await advanceRequest(db, deps, row, now);
  return { done: stateOf(advanced) !== "preview_starting" };
}

/** What the coding agent's job reads: the branch, where to start, and the task as data. */
export function buildContext(job: WorkflowJob): Record<string, unknown> {
  return job.context;
}

/** GitHub told us a run of a request ended (build or QA): move the request as far as that fact allows. */
export async function afterBuildRun(db: Db, deps: RequestDeps, job: WorkflowJob, now = new Date()): Promise<void> {
  if ((job.kind !== BUILD_JOB && job.kind !== QA_JOB) || !job.requestId) return;
  const [row] = await db.select().from(requests).where(eq(requests.id, job.requestId)).limit(1);
  if (!row) return;
  if (job.kind === QA_JOB) {
    const run = await latestQa(db, row.id);
    if (run?.jobId === job.id && stateOf(row) === "qa_running") await advanceRequest(db, deps, row, now);
    return;
  }
  const latest = await latestJob(db, row);
  if (latest?.id === job.id) await advanceRequest(db, deps, row, now);
}

// ---- Reading --------------------------------------------------------------------

function summary(row: RequestRow, scope: Scope, repo: string, requester: string | null): RequestSummary {
  const status = stateOf(row);
  return {
    id: row.id,
    number: row.number,
    title: specOf(row)?.title ?? `Request #${row.number}`,
    status,
    stage: requesterStage(status),
    repo,
    requester,
    mine: row.requesterId === scope.userId,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The requests this person may see: their own, or all of them for the people who review. */
export async function listRequests(db: DbOrTx, scope: Scope): Promise<RequestSummary[]> {
  if (!can(scope.role, "request.create") && !isReviewer(scope)) throw new AppError("forbidden");
  const rows = await db
    .select({ row: requests, owner: repos.owner, name: repos.name, requester: users.name })
    .from(requests)
    .innerJoin(repos, eq(repos.id, requests.repoId))
    .leftJoin(users, eq(users.id, requests.requesterId))
    .where(and(eq(requests.orgId, scope.orgId), isReviewer(scope) ? undefined : eq(requests.requesterId, scope.userId)))
    .orderBy(desc(requests.updatedAt))
    .limit(100);
  return rows.map((item) => summary(item.row, scope, `${item.owner}/${item.name}`, item.requester));
}

async function toView(db: Db, deps: RequestDeps, scope: Scope, row: RequestRow): Promise<RequestView> {
  const [meta] = await db
    .select({ owner: repos.owner, name: repos.name, removedAt: repos.removedAt, requester: users.name })
    .from(requests)
    .innerJoin(repos, eq(repos.id, requests.repoId))
    .leftJoin(users, eq(users.id, requests.requesterId))
    .where(eq(requests.id, row.id))
    .limit(1);
  const state = stateOf(row);
  const reviewer = isReviewer(scope);
  const acts = mayAct(scope, row);
  const feedback = await db.select().from(requestFeedback).where(eq(requestFeedback.requestId, row.id)).orderBy(asc(requestFeedback.createdAt));
  const job = await latestJob(db, row);
  const preview = await requestPreview(db, row.id);
  const repo = await repoOf(db, row);
  const previewAvailable = deps.sandbox !== null && repo !== null && (await previewPossible(db, repo)) !== null;
  const reviewable = state === "ready_for_requester" || state === "awaiting_validator";
  const qaRun = await currentQa(db, row);
  const [qaJob] = qaRun && reviewer ? await db.select().from(workflowJobs).where(eq(workflowJobs.id, qaRun.jobId)).limit(1) : [];
  const qaNotPassed = qaRun?.status === "done" && qaOutcomes(qaRun).some((item) => item.result !== "passed");
  const attachments = await storedAttachments(db, row);
  const [decider] = row.decidedBy ? await db.select({ name: users.name }).from(users).where(eq(users.id, row.decidedBy)).limit(1) : [];
  const ended = state === "merged" || state === "rejected";
  return {
    ...summary(row, scope, meta ? `${meta.owner}/${meta.name}` : "", meta?.requester ?? null),
    text: row.text,
    spec: specOf(row),
    specSource: row.specSource === "ai" ? "ai" : row.specSource === "manual" ? "manual" : null,
    questions: row.questions,
    answers: row.answers,
    branch: row.branch,
    pull: row.pullNumber && row.pullUrl ? { number: row.pullNumber, url: row.pullUrl } : null,
    report: parseReport(row.report),
    round: row.round,
    failure: (row.failure as RequestFailure | null) ?? null,
    failureDetail: row.failureDetail ?? [],
    feedback: feedback.map((item) => ({ kind: item.kind === "validator" ? "validator" : item.kind === "qa" ? "qa" : "requester", text: item.text, round: item.round, at: item.createdAt.toISOString() })),
    run: job ? jobView(job) : null,
    preview: preview ? await previewView(db, preview, reviewer) : null,
    previewAvailable,
    qaAvailable: previewAvailable && repo !== null && qaWanted(deps, repo, row),
    qa: qaRun ? qaView(qaRun) : null,
    qaRun: qaJob ? jobView(qaJob) : null,
    attachments: attachments.map((item) => ({ id: item.id, name: item.name })),
    decision: ended
      ? {
          kind: state,
          on: row.decision === "merge" || row.decision === "reject" ? "buildswipe" : "github",
          by: decider?.name ?? null,
          reason: (REJECT_REASONS as readonly string[]).includes(row.decisionReason ?? "") ? (row.decisionReason as RejectReason) : null,
          note: row.decisionNote,
          at: row.decidedAt?.toISOString() ?? null,
        }
      : null,
    can: {
      edit: acts && state === "spec_ready",
      attach: acts && state === "spec_ready" && deps.storage !== null,
      confirm: acts && state === "spec_ready",
      askChange: acts && state === "ready_for_requester",
      send: acts && state === "ready_for_requester",
      retry: acts && state === "failed",
      openPreview: (acts || reviewer) && reviewable && preview?.status === "ready",
      restartPreview: (acts || reviewer) && reviewable && previewAvailable && preview !== null && preview.status !== "ready" && preview.status !== "starting",
      seeLogs: reviewer,
      askFix: acts && state === "ready_for_requester" && qaNotPassed,
      rerunQa: acts && state === "ready_for_requester" && repo !== null && qaWanted(deps, repo, row) && preview?.status === "ready" && qaRun?.status !== "done",
      startChanges: acts && state === "changes_requested",
    },
    aiAvailable: deps.ai !== null,
  };
}

/** One request, moved forward first when an agent or a sandbox is at work: the screen that asks is also a clock. */
export async function getRequest(db: Db, deps: RequestDeps, scope: Scope, requestId: string, now = new Date()): Promise<RequestView> {
  const row = await visibleRequest(db, scope, requestId);
  return toView(db, deps, scope, await advanceRequest(db, deps, row, now));
}
