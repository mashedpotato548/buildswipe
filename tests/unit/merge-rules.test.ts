import { describe, expect, it } from "vitest";
import { canMerge, mergeBlockers, orderForReview, summarizeQa } from "@/features/deck/merge-rules";
import type { DeckCard, QaCriterion, QaResult } from "@/features/deck/types";

function qa(...results: QaResult[]): QaCriterion[] {
  return results.map((result, i) => ({
    id: `c${i}`,
    text: `Criterion ${i}`,
    result,
    videoUrl: "/v.mp4",
    posterUrl: "/v.jpg",
    durationSec: 5,
    steps: [],
  }));
}

function card(over: Partial<Pick<DeckCard, "checks" | "hasConflict" | "qa">> = {}) {
  return { checks: "passing" as const, hasConflict: false, qa: qa("passed"), ...over };
}

describe("merge gate", () => {
  it("allows a clean card", () => {
    expect(canMerge(card())).toBe(true);
    expect(mergeBlockers(card())).toEqual([]);
  });

  it("blocks while checks are red or still running", () => {
    expect(mergeBlockers(card({ checks: "failing" }))).toEqual([{ kind: "checks_failing" }]);
    expect(mergeBlockers(card({ checks: "pending" }))).toEqual([{ kind: "checks_pending" }]);
  });

  it("blocks on a conflict", () => {
    expect(mergeBlockers(card({ hasConflict: true }))).toEqual([{ kind: "conflict" }]);
  });

  it("blocks when any QA criterion failed, and counts them", () => {
    expect(mergeBlockers(card({ qa: qa("passed", "failed", "failed") }))).toEqual([
      { kind: "qa_failed", count: 2 },
    ]);
  });

  it("does not block on a blocked criterion", () => {
    expect(canMerge(card({ qa: qa("passed", "blocked") }))).toBe(true);
  });

  it("does not block when there is no QA at all", () => {
    expect(canMerge(card({ qa: [] }))).toBe(true);
  });

  it("reports every reason at once", () => {
    const blockers = mergeBlockers(card({ checks: "failing", hasConflict: true, qa: qa("failed") }));
    expect(blockers.map((b) => b.kind)).toEqual(["checks_failing", "conflict", "qa_failed"]);
  });
});

describe("QA summary", () => {
  it("counts results and takes the worst as overall", () => {
    expect(summarizeQa(qa("passed", "passed"))).toMatchObject({ passed: 2, total: 2, overall: "passed" });
    expect(summarizeQa(qa("passed", "blocked"))).toMatchObject({ blocked: 1, overall: "blocked" });
    expect(summarizeQa(qa("blocked", "failed", "passed"))).toMatchObject({ failed: 1, overall: "failed" });
    expect(summarizeQa([])).toMatchObject({ total: 0, overall: null });
  });

  it("orders failures first, then blocked, then passed, keeping the original order within each", () => {
    const ordered = orderForReview(qa("passed", "failed", "blocked", "passed", "failed"));
    expect(ordered.map((c) => c.id)).toEqual(["c1", "c4", "c2", "c0", "c3"]);
  });
});
