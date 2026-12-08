import type { ChecksState } from "./types";

/**
 * One answer from the two ways a repository reports its checks on a commit
 * (GitHub "check runs" and the older "commit statuses"), read from GitHub's
 * documentation:
 * - a check run is over when its status is `completed`; its conclusion then
 *   says how;
 * - the combined status answers `pending` when there is NO status at all, so
 *   the count has to be looked at before the state.
 */

export type CheckRun = { name: string; status: string | null; conclusion: string | null; app: string | null };
export type CombinedStatus = { state: string | null; total: number };

/** Conclusions that do not make a commit worse. */
const FINE = new Set(["success", "neutral", "skipped"]);

/**
 * Our own workflows (the coding agent, the filmed tests) are not the
 * customer's checks: a QA run that could not start must not make the card
 * look red.
 */
export const OWN_JOBS: readonly string[] = ["Coding agent", "Publish the branch", "Filmed QA", "Preview configuration", "Claude connection test"];

export function combineChecks(runs: readonly CheckRun[], statuses: CombinedStatus): ChecksState {
  const theirs = runs.filter((run) => !(run.app === "github-actions" && OWN_JOBS.includes(run.name)));
  const hasStatuses = statuses.total > 0;
  if (theirs.length === 0 && !hasStatuses) return "none";
  const failing = theirs.some((run) => run.status === "completed" && !FINE.has(run.conclusion ?? "")) || (hasStatuses && (statuses.state === "failure" || statuses.state === "error"));
  if (failing) return "failing";
  const pending = theirs.some((run) => run.status !== "completed") || (hasStatuses && statuses.state !== "success");
  return pending ? "pending" : "passing";
}
