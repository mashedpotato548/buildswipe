/**
 * Shapes shown on a Validator card (PROMPT_MVP §6.9).
 * Step 1 fills them with sample data; step 7 fills them from GitHub and QA.
 */

export type QaResult = "passed" | "failed" | "blocked";

export type QaStep = {
  /** Seconds from the start of the recording. */
  atSec: number;
  label: string;
};

export type QaCriterion = {
  id: string;
  /** The acceptance criterion, as written on the request sheet. */
  text: string;
  result: QaResult;
  /** One line, required for `failed` and `blocked`. */
  reason?: string;
  videoUrl: string;
  posterUrl: string;
  durationSec: number;
  steps: QaStep[];
};

export type RiskLevel = "low" | "medium" | "high";

export type ChecksState = "passing" | "failing" | "pending";

export type ChangedFile = {
  path: string;
  additions: number;
  deletions: number;
};

export type DeckCard = {
  id: string;
  title: string;
  requester: string;
  /** `owner/name` */
  repo: string;
  /** ISO timestamp of when the card reached the Validator. */
  sentAt: string;
  /** "What changes": three bullets at most, written from the real diff. */
  changes: string[];
  qa: QaCriterion[];
  risk: { level: RiskLevel; reasons: string[] };
  checks: ChecksState;
  hasConflict: boolean;
  additions: number;
  deletions: number;
  files: ChangedFile[];
  previewUrl: string;
  githubUrl: string;
};

/** The three decisions a Validator can take on a card. */
export type DecisionAction = "merge" | "reject" | "changes";

/** Why a card cannot be merged right now. */
export type MergeBlocker =
  | { kind: "checks_failing" }
  | { kind: "checks_pending" }
  | { kind: "conflict" }
  | { kind: "qa_failed"; count: number };

export const REJECT_REASONS = [
  "notNeeded",
  "wrongApproach",
  "tooRisky",
  "duplicate",
] as const;

export type RejectReason = (typeof REJECT_REASONS)[number];
