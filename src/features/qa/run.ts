import { z } from "zod";
import type { QaResult, QaStep } from "@/features/deck/types";
import { oneLine } from "@/features/requests/spec";

/**
 * The rules of a filmed QA run (PROMPT_MVP §6.7), kept apart from the server
 * so they can be tested alone. The report comes from a GitHub runner in the
 * customer's repository: it is data, cleaned and checked here before
 * anything is stored or shown.
 */

/** Recordings and their report are kept this long, then deleted by the storage itself. */
export const QA_RETENTION_DAYS = 30;
export const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
export const MAX_POSTER_BYTES = 1024 * 1024;
export const MAX_QA_CRITERIA = 8;

/** Fifteen minutes plus two per criterion, never more than forty-five. */
export function qaMinutes(criteria: number): number {
  return Math.min(45, 15 + 2 * Math.max(0, criteria));
}

export const QA_LIMITS = { reason: 240, label: 120, steps: 40 } as const;

export const qaReportSchema = z.object({
  criteria: z
    .array(
      z.object({
        index: z.number().int().min(0).max(MAX_QA_CRITERIA - 1),
        result: z.enum(["passed", "failed", "blocked"]),
        reason: z.string().max(2_000).nullish(),
        attempts: z.number().int().min(1).max(2).default(1),
        steps: z
          .array(z.object({ atSec: z.number().min(0).max(3_600), label: z.string().max(1_000) }))
          .max(200)
          .default([]),
        durationSec: z.number().min(0).max(3_600).default(0),
        video: z.boolean().default(false),
        poster: z.boolean().default(false),
      }),
    )
    .max(MAX_QA_CRITERIA),
});
export type QaReport = z.infer<typeof qaReportSchema>;

/** One criterion once the run is over, as stored. */
export type QaOutcome = {
  text: string;
  result: QaResult;
  reason: string | null;
  attempts: number;
  steps: QaStep[];
  durationSec: number;
  video: boolean;
  poster: boolean;
};

export const QA_REASONS = {
  notTested: "This criterion was not tested.",
  noRecording: "The test left no recording, so its result cannot be shown.",
  noReason: "The tester gave no reason.",
  notRun: "The tests could not run.",
} as const;

/**
 * Lines the report up with the criteria of the sheet, in their order.
 * A criterion the report does not mention is blocked. A "passed" without a
 * recording we can find in our storage is not shown as passed: the recording
 * is the proof.
 */
export function settleReport(criteria: readonly string[], report: QaReport | null, stored: (index: number, kind: "video" | "poster") => boolean): QaOutcome[] {
  return criteria.slice(0, MAX_QA_CRITERIA).map((text, index) => {
    const entry = report?.criteria.find((item) => item.index === index);
    if (!entry) return { text, result: "blocked", reason: QA_REASONS.notTested, attempts: 1, steps: [], durationSec: 0, video: false, poster: false };
    const video = entry.video && stored(index, "video");
    const poster = video && entry.poster && stored(index, "poster");
    const result: QaResult = entry.result === "passed" && !video ? "blocked" : entry.result;
    const said = oneLine(entry.reason ?? "", QA_LIMITS.reason);
    const reason = result === "passed" ? null : entry.result === "passed" ? QA_REASONS.noRecording : said || QA_REASONS.noReason;
    const durationSec = video ? Math.round(entry.durationSec * 10) / 10 : 0;
    const steps = video
      ? entry.steps
          .map((step) => ({ atSec: Math.min(durationSec, Math.round(step.atSec * 10) / 10), label: oneLine(step.label, QA_LIMITS.label) }))
          .filter((step) => step.label.length > 0)
          .sort((a, b) => a.atSec - b.atSec)
          .slice(0, QA_LIMITS.steps)
      : [];
    return { text, result, reason, attempts: entry.attempts, steps, durationSec, video, poster };
  });
}

/** Every criterion blocked, with one reason: the run never produced a report. */
export function blockedOutcomes(criteria: readonly string[], reason: string): QaOutcome[] {
  return criteria.slice(0, MAX_QA_CRITERIA).map((text) => ({ text, result: "blocked", reason, attempts: 1, steps: [], durationSec: 0, video: false, poster: false }));
}

export type QaScore = { passed: number; failed: number; blocked: number; total: number };

export function qaScore(outcomes: readonly Pick<QaOutcome, "result">[]): QaScore {
  const count = (result: QaResult) => outcomes.filter((item) => item.result === result).length;
  return { passed: count("passed"), failed: count("failed"), blocked: count("blocked"), total: outcomes.length };
}

/** What the coding agent is told when a person asks for a fix after QA: the facts of the report, as data. */
export function fixRequest(outcomes: readonly QaOutcome[]): string {
  const lines = outcomes
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.result !== "passed")
    .map(({ item, index }) => `- Criterion ${index + 1} (${item.result}): "${item.text.replace(/[.\s]+$/, "")}". What the tester saw: ${item.reason ?? QA_REASONS.noReason}`);
  return ["The automated browser tests did not pass on these acceptance criteria:", ...lines].join("\n");
}

/** Where the files of one run live in our storage. Built from ids only. */
export function qaKey(input: { orgId: string; requestId: string; runId: string; index: number; kind: "video" | "poster" }): string {
  return `qa/${input.orgId}/${input.requestId}/${input.runId}/${input.index}.${input.kind === "video" ? "mp4" : "jpg"}`;
}
