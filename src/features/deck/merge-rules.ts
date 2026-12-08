import type { DeckCard, MergeBlocker, QaCriterion, QaResult } from "./types";

/**
 * Deterministic merge gate (PROMPT_MVP §6.9).
 *
 * A card cannot be merged while checks are red or running, while the branch
 * conflicts, or while any QA criterion is `failed`. A `blocked` criterion does
 * not block the merge (it raises the risk instead).
 *
 * The interface uses this to make the card resist. The server will apply the
 * same function before talking to GitHub (step 7): the interface is never the
 * only guard.
 */
export function mergeBlockers(
  card: Pick<DeckCard, "checks" | "hasConflict" | "qa"> & Pick<Partial<DeckCard>, "headMoved">,
): MergeBlocker[] {
  const blockers: MergeBlocker[] = [];
  if (card.checks === "failing") blockers.push({ kind: "checks_failing" });
  if (card.checks === "pending") blockers.push({ kind: "checks_pending" });
  if (card.hasConflict) blockers.push({ kind: "conflict" });
  if (card.headMoved) blockers.push({ kind: "head_moved" });
  const failed = card.qa.filter((c) => c.result === "failed").length;
  if (failed > 0) blockers.push({ kind: "qa_failed", count: failed });
  return blockers;
}

export function canMerge(card: Pick<DeckCard, "checks" | "hasConflict" | "qa"> & Pick<Partial<DeckCard>, "headMoved">): boolean {
  return mergeBlockers(card).length === 0;
}

export type QaSummary = {
  passed: number;
  failed: number;
  blocked: number;
  total: number;
  /** Worst result across criteria; `null` when there is no QA. */
  overall: QaResult | null;
};

export function summarizeQa(qa: readonly QaCriterion[]): QaSummary {
  const passed = qa.filter((c) => c.result === "passed").length;
  const failed = qa.filter((c) => c.result === "failed").length;
  const blocked = qa.filter((c) => c.result === "blocked").length;
  const overall: QaResult | null =
    qa.length === 0 ? null : failed > 0 ? "failed" : blocked > 0 ? "blocked" : "passed";
  return { passed, failed, blocked, total: qa.length, overall };
}

const RESULT_ORDER: Record<QaResult, number> = { failed: 0, blocked: 1, passed: 2 };

/** QA player order: failures first, then blocked, then passed. Stable. */
export function orderForReview<T extends { result: QaResult }>(qa: readonly T[]): T[] {
  return qa
    .map((c, i) => ({ c, i }))
    .sort((a, b) => RESULT_ORDER[a.c.result] - RESULT_ORDER[b.c.result] || a.i - b.i)
    .map(({ c }) => c);
}
