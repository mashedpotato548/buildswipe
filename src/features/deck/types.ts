/**
 * Shapes shown on a Validator card (PROMPT_MVP §6.9). Sample cards fill them
 * with sample data; a workspace's cards are built on the server from the
 * request, GitHub and the filmed tests (src/server/services/cards.ts).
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

/** `none`: the repository runs no check on this commit. It does not block a merge. */
export type ChecksState = "passing" | "failing" | "pending" | "none";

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
  /** The branch moved on GitHub after the commit that was checked and tested. */
  headMoved?: boolean;
  additions: number;
  deletions: number;
  files: ChangedFile[];
  /** `null` when the request has no preview to open. */
  previewUrl: string | null;
  /** A workspace's card: the page of the request behind it. */
  requestUrl?: string;
  githubUrl: string;
  /** A workspace's card: the request behind it, and which of its rounds this card shows. */
  request?: { id: string; round: number };
  /** A sample card shown among a workspace's cards (demo mode, PROMPT_MVP §6.13): says so on its face. */
  demo?: boolean;
};

/** The three decisions a Validator can take on a card. */
export type DecisionAction = "merge" | "reject" | "changes";

/** Why a card cannot be merged right now. */
export type MergeBlocker =
  | { kind: "checks_failing" }
  | { kind: "checks_pending" }
  | { kind: "conflict" }
  | { kind: "head_moved" }
  | { kind: "qa_failed"; count: number }
  /** GitHub itself said no (a rule of the repository, for instance). Only the server can know. */
  | { kind: "github_refused" };

export const REJECT_REASONS = [
  "notNeeded",
  "wrongApproach",
  "tooRisky",
  "duplicate",
] as const;

export type RejectReason = (typeof REJECT_REASONS)[number];
