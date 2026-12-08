import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import { mergeBlockers } from "@/features/deck/merge-rules";
import { assessRisk } from "@/features/deck/risk";
import { REJECT_REASONS, type DeckCard, type DecisionAction, type MergeBlocker, type QaCriterion, type RejectReason } from "@/features/deck/types";
import { mayDecideOn, mergeMethodOf } from "@/features/repos/settings";
import { pullTitle } from "@/features/requests/pull-body";
import { cleanText, SPEC_LIMITS } from "@/features/requests/spec";
import { m } from "@/i18n";
import { decisions, repos, requestFeedback, requests, users } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { consumeRate, RATE_RULES } from "../rate-limit";
import { requirePermission, type Scope } from "../tenant";
import { recordAudit } from "./audit";
import { readSnapshot, refreshCard, snapshotIsStale, type CardSnapshot, type PullFate } from "./card-snapshot";
import { notifyUser } from "./notify";
import { requestPreview, stopRequestPreviews } from "./previews";
import { qaOutcomes, type QaRun } from "./qa";
import { channels, currentQa, launchBuild, move, reload, repoOf, specOf, stateOf, type RequestDeps, type RequestRow } from "./requests";

/**
 * The Validators' deck with real cards (PROMPT_MVP §6.9), and the three
 * decisions. The interface makes a card resist; this file is where the rules
 * are applied for good: role, merge rules read again on GitHub, one decision
 * per card, each decision carried out once.
 */

/** How many cards are read again on GitHub during one look at the deck. The others wait for the next look. */
const REFRESH_PER_LOOK = 4;
const MAX_CARDS = 50;
/** A decision still being carried out makes GitHub's own news about the pull request wait this long. */
const DECISION_IN_FLIGHT_MS = 120_000;

const titleOf = (row: RequestRow) => specOf(row)?.title ?? `Request #${row.number}`;

function qaCriteria(run: QaRun | null): QaCriterion[] | null {
  // A run that could not test anything left every criterion "blocked": the card says so.
  if (!run || run.status === "running") return null;
  // Links to the recordings live a few minutes: the deck asks for them when the player opens.
  return qaOutcomes(run).map((item, index) => ({
    id: String(index),
    text: item.text,
    result: item.result,
    reason: item.reason ?? undefined,
    videoUrl: "",
    posterUrl: "",
    durationSec: item.durationSec,
    steps: item.steps,
  }));
}

/** The card of one request, from what was last read on GitHub and the filmed tests of the current commit. */
function toCard(row: RequestRow, extra: { slug: string; repo: string; requester: string | null; snapshot: CardSnapshot | null; qa: QaCriterion[] | null; previewId: string | null }): DeckCard {
  const { snapshot } = extra;
  const qa = extra.qa ?? [];
  // Until GitHub has been read, nothing says the checks are green: the card waits.
  const checks = snapshot?.checks ?? "pending";
  const risk = assessRisk({
    files: snapshot?.files ?? [],
    protectedHits: snapshot?.protectedHits ?? 0,
    additions: snapshot?.additions ?? 0,
    deletions: snapshot?.deletions ?? 0,
    truncated: snapshot?.truncated ?? false,
    checks,
    qa: extra.qa ? qa.map((item) => item.result) : null,
  });
  const requestUrl = `/w/${extra.slug}/requests/${row.id}`;
  return {
    id: `${row.id}:${row.round}`,
    title: titleOf(row),
    requester: extra.requester ?? m.requests.someone,
    repo: extra.repo,
    sentAt: (row.sentAt ?? row.updatedAt).toISOString(),
    changes: snapshot?.summary ?? [m.card.notRead],
    qa,
    risk: { level: risk.level, reasons: risk.reasons.map((reason) => m.card.riskReasons[reason]) },
    checks,
    hasConflict: snapshot?.mergeable === false,
    headMoved: snapshot !== null && row.headSha !== null && snapshot.headSha !== row.headSha,
    additions: snapshot?.additions ?? 0,
    deletions: snapshot?.deletions ?? 0,
    files: snapshot?.files ?? [],
    previewUrl: extra.previewId ? `/w/${extra.slug}/previews/${extra.previewId}` : null,
    requestUrl,
    githubUrl: row.pullUrl ?? requestUrl,
    request: { id: row.id, round: row.round },
  };
}

/** Is a Validator's own decision on this request being carried out right now? */
async function decisionInFlight(db: DbOrTx, requestId: string, now: Date): Promise<boolean> {
  const [live] = await db
    .select({ id: decisions.id })
    .from(decisions)
    .where(and(eq(decisions.requestId, requestId), isNull(decisions.outcome), gt(decisions.createdAt, new Date(now.getTime() - DECISION_IN_FLIGHT_MS))))
    .limit(1);
  return live !== undefined;
}

/**
 * GitHub says the pull request of a request was merged or closed there, by a
 * person with access to the repository. The request says what is true, its
 * sandbox is destroyed, and the Requester is told.
 */
export async function settleOutside(db: Db, deps: RequestDeps, row: RequestRow, fate: "merged" | "closed", now = new Date()): Promise<RequestRow | null> {
  const moved = await move(
    db,
    row,
    { type: fate === "merged" ? "pullMerged" : "pullClosed" },
    { decision: fate === "merged" ? "mergedOnGithub" : "closedOnGithub", decidedAt: now, card: null, cardAt: null },
    now,
  );
  if (!moved) return null;
  await endPreview(db, deps, row, now);
  await recordAudit(db, { orgId: row.orgId, actorId: null, action: fate === "merged" ? "request.mergedOnGithub" : "request.closedOnGithub", detail: { request: row.number, pull: row.pullNumber } });
  if (row.requesterId) {
    await notifyUser(db, channels(deps), { userId: row.requesterId, orgId: row.orgId, event: { kind: fate === "merged" ? "request.merged" : "request.rejected", requestId: row.id, title: titleOf(row) } }, now);
  }
  return moved;
}

/** GitHub's webhook about a pull request we opened for a request. Returns whether it concerned one. */
export async function pullRequestNews(
  db: Db,
  deps: RequestDeps,
  input: { githubRepoId: number; number: number; fate: "merged" | "closed" | "changed" },
  now = new Date(),
): Promise<boolean> {
  const [found] = await db
    .select({ row: requests })
    .from(requests)
    .innerJoin(repos, eq(repos.id, requests.repoId))
    .where(and(eq(repos.githubRepoId, input.githubRepoId), isNull(repos.removedAt), eq(requests.pullNumber, input.number)))
    .limit(1);
  if (!found) return false;
  if (input.fate === "changed") {
    await db.update(requests).set({ cardAt: null }).where(eq(requests.id, found.row.id));
    return true;
  }
  // Our own merge or close also comes back as a webhook: the decision that caused it finishes the work.
  if (await decisionInFlight(db, found.row.id, now)) return true;
  await settleOutside(db, deps, found.row, input.fate, now);
  return true;
}

/** GitHub's webhook about checks on a commit: the cards on that commit are read again at the next look. */
export async function checksNews(db: Db, input: { githubRepoId: number; sha: string }): Promise<boolean> {
  const repoIds = (await db.select({ id: repos.id }).from(repos).where(and(eq(repos.githubRepoId, input.githubRepoId), isNull(repos.removedAt)))).map((repo) => repo.id);
  if (repoIds.length === 0) return false;
  const changed = await db
    .update(requests)
    .set({ cardAt: null })
    .where(and(inArray(requests.repoId, repoIds), eq(requests.headSha, input.sha), eq(requests.status, "awaiting_validator")))
    .returning({ id: requests.id });
  return changed.length > 0;
}

/** The cards waiting for a decision in this workspace, oldest first. Only the people who review see them. */
export async function listCards(db: Db, deps: RequestDeps, scope: Scope, now = new Date()): Promise<DeckCard[]> {
  requirePermission(scope, "deck.view");
  const waiting = await db
    .select({ row: requests, repo: repos, requester: users.name })
    .from(requests)
    .innerJoin(repos, eq(repos.id, requests.repoId))
    .leftJoin(users, eq(users.id, requests.requesterId))
    .where(and(eq(requests.orgId, scope.orgId), eq(requests.status, "awaiting_validator")))
    .orderBy(asc(requests.sentAt), asc(requests.number))
    .limit(MAX_CARDS);

  // A repository may name its Validators (PROMPT_MVP §6.10): the others do not get its cards.
  const mine = waiting.filter((item) => mayDecideOn(item.repo.validatorIds, scope.userId));

  // A look at the deck is also the clock that reads GitHub again, a few cards at a time.
  const stale = mine.filter((item) => item.repo.removedAt === null && snapshotIsStale(item.row, now)).slice(0, REFRESH_PER_LOOK);
  const fresh = new Map<string, { snapshot: CardSnapshot | null; fate: PullFate }>();
  await Promise.all(
    stale.map(async (item) => {
      // GitHub out of reach: the card keeps what was read before.
      const read = await refreshCard(db, deps, item.row, item.repo, titleOf(item.row), now).catch(() => null);
      if (read) fresh.set(item.row.id, read);
    }),
  );

  const cards: DeckCard[] = [];
  for (const item of mine) {
    const read = fresh.get(item.row.id);
    if (read && (read.fate === "merged" || read.fate === "closed")) {
      // Merged or closed on GitHub while the card waited (and no webhook told us): there is no card any more.
      if (!(await decisionInFlight(db, item.row.id, now))) await settleOutside(db, deps, item.row, read.fate, now);
      continue;
    }
    const preview = await requestPreview(db, item.row.id);
    cards.push(
      toCard(item.row, {
        slug: scope.orgSlug,
        repo: `${item.repo.owner}/${item.repo.name}`,
        requester: item.requester,
        snapshot: read?.snapshot ?? readSnapshot(item.row.card),
        qa: qaCriteria(await currentQa(db, item.row)),
        previewId: preview && (preview.status === "ready" || preview.status === "starting") ? preview.id : null,
      }),
    );
  }
  return cards;
}

// ---- Decisions --------------------------------------------------------------------

export type DecisionInput = { id: string; action: DecisionAction; round: number; reason?: RejectReason; note?: string };
export type DecisionResult = { outcome: "done" } | { outcome: "blocked"; blockers: MergeBlocker[] } | { outcome: "gone" };

const isReason = (value: unknown): value is RejectReason => typeof value === "string" && (REJECT_REASONS as readonly string[]).includes(value);

/** The state a request is in once this decision has been carried out. */
function carriedOut(action: DecisionAction, row: RequestRow, input: DecisionInput): boolean {
  const state = stateOf(row);
  if (action === "merge") return state === "merged";
  if (action === "reject") return state === "rejected";
  // After "request changes" the request is with the agent again, one round later.
  return row.round > input.round;
}

async function finish(db: DbOrTx, requestId: string, id: string, result: DecisionResult, now: Date): Promise<DecisionResult> {
  await db
    .update(decisions)
    .set({ outcome: result.outcome, blockers: result.outcome === "blocked" ? result.blockers.map((blocker) => ({ ...blocker })) : null, finishedAt: now })
    .where(and(eq(decisions.requestId, requestId), eq(decisions.id, id)));
  return result;
}

/** A decided request needs no sandbox any more (PROMPT_MVP §10): destroyed, and written in the log. */
async function endPreview(db: Db, deps: RequestDeps, row: RequestRow, now: Date): Promise<void> {
  const stopped = await stopRequestPreviews(db, deps.sandbox, row.id, now);
  if (stopped > 0) await recordAudit(db, { orgId: row.orgId, actorId: null, action: "preview.stopped", detail: { request: row.number, kind: "request" } });
}

const BLOCKER_KINDS = new Set<string>(["checks_failing", "checks_pending", "conflict", "head_moved", "qa_failed", "github_refused"]);
function storedBlockers(value: unknown): MergeBlocker[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): MergeBlocker[] => {
    if (typeof item !== "object" || item === null) return [];
    const { kind, count } = item as { kind?: unknown; count?: unknown };
    if (typeof kind !== "string" || !BLOCKER_KINDS.has(kind)) return [];
    return [kind === "qa_failed" ? { kind, count: typeof count === "number" ? count : 1 } : ({ kind } as MergeBlocker)];
  });
}

/**
 * A Validator's decision on a card. Only a person with the right to decide
 * gets here, and only here is anything merged (PROMPT_MVP §2, §6.9).
 *
 * The decision carries an id made on the device: the same id arriving twice
 * is answered the same way and carried out once. Every step can be run again
 * after a crash: GitHub is asked what is true before anything is done.
 */
export async function decideCard(db: Db, deps: RequestDeps, scope: Scope, requestId: string, input: DecisionInput, now = new Date()): Promise<DecisionResult> {
  requirePermission(scope, "deck.decide");
  const [row] = await db
    .select()
    .from(requests)
    .where(and(eq(requests.id, requestId), eq(requests.orgId, scope.orgId)))
    .limit(1);
  if (!row) throw new AppError("notFound");
  // The role is not enough where the repository names its Validators.
  const [rules] = await db.select({ validatorIds: repos.validatorIds }).from(repos).where(eq(repos.id, row.repoId)).limit(1);
  if (!mayDecideOn(rules?.validatorIds, scope.userId)) throw new AppError("forbidden");

  const note = cleanText(input.note ?? "", SPEC_LIMITS.feedback);
  const reason = isReason(input.reason) ? input.reason : null;
  if (input.action === "reject" && !reason && note.length < 3) throw new AppError("invalid");
  if (input.action === "changes" && note.length < 3) throw new AppError("invalid");

  const [known] = await db
    .select()
    .from(decisions)
    .where(and(eq(decisions.requestId, row.id), eq(decisions.id, input.id)))
    .limit(1);
  if (known) {
    // The same id again: never a second, different decision under it.
    if (known.userId !== scope.userId || known.action !== input.action) return { outcome: "gone" };
    if (known.outcome === "done" || known.outcome === "gone") return { outcome: known.outcome };
    if (known.outcome === "blocked") return { outcome: "blocked", blockers: storedBlockers(known.blockers) };
    // Started and never finished (the function died half-way): finish it now.
    if (carriedOut(input.action, row, input)) return finish(db, row.id, input.id, { outcome: "done" }, now);
  }
  if (stateOf(row) !== "awaiting_validator" || row.round !== input.round) {
    // Someone else decided first, or this card showed an older round of the request.
    return known ? finish(db, row.id, input.id, { outcome: "gone" }, now) : { outcome: "gone" };
  }
  if (!known) {
    await db.insert(decisions).values({ requestId: row.id, id: input.id, orgId: scope.orgId, userId: scope.userId, action: input.action, round: row.round, createdAt: now }).onConflictDoNothing();
  }

  const result = input.action === "merge" ? await merge(db, deps, scope, row, now) : input.action === "reject" ? await reject(db, deps, scope, row, { reason, note }, now) : await askChanges(db, deps, scope, row, note, now);
  return finish(db, row.id, input.id, result, now);
}

async function merge(db: Db, deps: RequestDeps, scope: Scope, row: RequestRow, now: Date): Promise<DecisionResult> {
  const repo = await repoOf(db, row);
  const spec = specOf(row);
  if (!deps.github || !repo || !spec || !row.pullNumber || !row.headSha) return { outcome: "blocked", blockers: [{ kind: "github_refused" }] };

  // Never from what the card showed a moment ago: GitHub is read again now.
  const read = await refreshCard(db, deps, row, repo, spec.title, now);
  if (read.fate === "closed") {
    await settleOutside(db, deps, row, "closed", now);
    return { outcome: "gone" };
  }
  if (read.fate === "unknown" || (read.fate === "open" && !read.snapshot)) throw new Error("the pull request could not be read");

  if (read.fate === "open" && read.snapshot) {
    const snapshot = read.snapshot;
    const qa = qaCriteria(await currentQa(db, row)) ?? [];
    const blockers = mergeBlockers({ checks: snapshot.checks, hasConflict: snapshot.mergeable === false, headMoved: snapshot.headSha !== row.headSha, qa });
    if (blockers.length > 0) return { outcome: "blocked", blockers };

    const token = await deps.github.installationToken(repo.installationId, repo.githubRepoId, { contents: "write", pull_requests: "write" });
    if (!token) throw new Error("no token to merge with");
    if (snapshot.draft) await deps.github.markPullReady(token, snapshot.nodeId);
    const method = mergeMethodOf(repo.mergeMethod);
    const [validator] = await db.select({ name: users.name }).from(users).where(eq(users.id, scope.userId)).limit(1);
    const outcome = await deps.github.mergePull(token, repo, row.pullNumber, {
      // Only the commit that was checked and tested: if the branch moved, GitHub refuses.
      sha: row.headSha,
      method,
      // Our words and the confirmed sheet's title; nothing written by the agent.
      title: `${pullTitle(spec)} (#${row.pullNumber})`,
      message: `Request #${row.number} in BuildSwipe. Merged by ${cleanText(validator?.name ?? "a Validator", 80)}.`,
    });
    if (outcome === "headMoved") {
      await db.update(requests).set({ cardAt: null }).where(eq(requests.id, row.id));
      return { outcome: "blocked", blockers: [{ kind: "head_moved" }] };
    }
    if (outcome === "refused") {
      // Unless it was merged in the same second by someone else, GitHub said no.
      const again = await deps.github.getPull(token, repo, row.pullNumber);
      if (!again?.merged) {
        await db.update(requests).set({ cardAt: null }).where(eq(requests.id, row.id));
        return { outcome: "blocked", blockers: [{ kind: "github_refused" }] };
      }
    }
    // The branch has served: best effort, the merge is what matters.
    if (row.branch) await deps.github.deleteBranch(token, repo, row.branch).catch(() => {});
  }

  // Merged on GitHub, by this decision (or found merged while carrying it out).
  const patch = { decision: "merge", decidedBy: scope.userId, decidedAt: now, card: null, cardAt: null };
  const moved = await move(db, row, { type: "merged" }, patch, now);
  if (!moved) {
    // GitHub's own news got there first: the decision is still this Validator's.
    const current = await reload(db, row);
    if (stateOf(current) !== "merged") return { outcome: "gone" };
    await db.update(requests).set({ decision: "merge", decidedBy: scope.userId }).where(and(eq(requests.id, row.id), isNull(requests.decidedBy)));
  }
  await endPreview(db, deps, row, now);
  await recordAudit(db, { orgId: row.orgId, actorId: scope.userId, action: "request.merged", detail: { request: row.number, pull: row.pullNumber, method: repo.mergeMethod } });
  if (row.requesterId) await notifyUser(db, channels(deps), { userId: row.requesterId, orgId: row.orgId, event: { kind: "request.merged", requestId: row.id, title: titleOf(row) } }, now);
  return { outcome: "done" };
}

async function reject(db: Db, deps: RequestDeps, scope: Scope, row: RequestRow, why: { reason: RejectReason | null; note: string }, now: Date): Promise<DecisionResult> {
  const repo = await repoOf(db, row);
  if (deps.github && repo && row.pullNumber) {
    const token = await deps.github.installationToken(repo.installationId, repo.githubRepoId, { pull_requests: "write" });
    if (!token) throw new Error("no token to close the pull request with");
    await deps.github.closePull(token, repo, row.pullNumber);
  }
  const patch = { decision: "reject", decidedBy: scope.userId, decisionReason: why.reason, decisionNote: why.note || null, decidedAt: now, card: null, cardAt: null };
  const moved = await move(db, row, { type: "rejected" }, patch, now);
  if (!moved) {
    const current = await reload(db, row);
    if (stateOf(current) !== "rejected") return { outcome: "gone" };
    // GitHub's news of our own close got there first: the reason is still this Validator's.
    await db
      .update(requests)
      .set({ decision: "reject", decidedBy: scope.userId, decisionReason: why.reason, decisionNote: why.note || null })
      .where(and(eq(requests.id, row.id), isNull(requests.decidedBy)));
  }
  await endPreview(db, deps, row, now);
  await recordAudit(db, { orgId: row.orgId, actorId: scope.userId, action: "request.rejected", detail: { request: row.number, ...(why.reason ? { reason: why.reason } : {}) } });
  if (row.requesterId) await notifyUser(db, channels(deps), { userId: row.requesterId, orgId: row.orgId, event: { kind: "request.rejected", requestId: row.id, title: titleOf(row) } }, now);
  return { outcome: "done" };
}

/**
 * "Request changes": the Validator's words become one more fact of the task,
 * and the coding agent goes back to the same branch, on the Requester's
 * Claude secret as always. Then preview, tests, and the Requester sends again.
 */
async function askChanges(db: Db, deps: RequestDeps, scope: Scope, row: RequestRow, note: string, now: Date): Promise<DecisionResult> {
  const round = row.round + 1;
  const asked = await move(db, row, { type: "validatorAskedChanges" }, { round, readyAt: null, sentAt: null, card: null, cardAt: null, failure: null, failureDetail: null }, now);
  if (!asked) return { outcome: "gone" };
  await db.insert(requestFeedback).values({ orgId: row.orgId, requestId: row.id, authorId: scope.userId, kind: "validator", text: note, round, createdAt: now });
  await recordAudit(db, { orgId: row.orgId, actorId: scope.userId, action: "request.changesRequested", detail: { request: row.number, round } });
  if (row.requesterId) await notifyUser(db, channels(deps), { userId: row.requesterId, orgId: row.orgId, event: { kind: "request.changes", requestId: row.id, title: titleOf(row), round } }, now);

  // Too many runs this hour: the request waits in "changes requested" and the Requester starts the agent.
  const allowed = await consumeRate(db, `requestBuild:${row.orgId}`, RATE_RULES.requestBuild, now).then(
    () => true,
    () => false,
  );
  if (!allowed) return { outcome: "done" };
  const building = await move(db, asked, { type: "changeAsked" }, {}, now);
  if (building) await launchBuild(db, deps, building, scope.userId, now);
  return { outcome: "done" };
}
