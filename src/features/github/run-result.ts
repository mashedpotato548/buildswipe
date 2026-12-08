import { STEP } from "./workflows";

/** Why a "Run a test" did not end green, in words the guide can act on. */
export type TestFailure =
  | "secretMissing" // no secret with that name in the repository
  | "badSecretName" // the workflow refused the name
  | "claudeRejected" // Claude did not accept the credential (expired, revoked, wrong value)
  | "workflowMissing" // the workflow file is not on the default branch
  | "notStarted" // GitHub accepted nothing, or the run never appeared
  | "cancelled"
  | "timedOut" // we waited too long for a result
  | "other";

export type TestOutcome = { status: "ok" } | { status: "failed"; failure: TestFailure };

type Job = { conclusion: string | null; steps: { name: string; conclusion: string | null }[] };

/**
 * Turns a finished workflow run into green or a reason. The first failed step
 * tells which of our checks stopped the run.
 */
export function interpretTestRun(conclusion: string | null, jobs: Job[]): TestOutcome {
  if (conclusion === "success") return { status: "ok" };
  if (conclusion === "cancelled") return { status: "failed", failure: "cancelled" };
  const failedStep = jobs.flatMap((job) => job.steps).find((step) => step.conclusion === "failure");
  switch (failedStep?.name) {
    case STEP.secretName:
      return { status: "failed", failure: "badSecretName" };
    case STEP.secretPresent:
      return { status: "failed", failure: "secretMissing" };
    case STEP.claude:
      return { status: "failed", failure: "claudeRejected" };
    default:
      return { status: "failed", failure: conclusion === "timed_out" ? "timedOut" : "other" };
  }
}

/** A test with no answer after this long is reported as failed instead of spinning forever. */
export const TEST_TIMEOUT_MS = 10 * 60 * 1000;

/** Why a job of an agent did not bring back its work. */
export type JobRunFailure =
  | TestFailure
  | "agentFailed" // Claude Code stopped with an error (out of turns, quota, crash)
  | "exchangeFailed" // the run could not talk to BuildSwipe
  | "noChanges" // the coding agent changed no file, or far too many
  | "applyFailed" // its changes could not be applied on the branch
  | "refused" // BuildSwipe refused the changes (protected paths)
  | "pushFailed" // GitHub refused the push
  | "toolsFailed"; // the test browser could not be installed on the runner

const STEP_FAILURES: Record<string, JobRunFailure> = {
  [STEP.analyse]: "agentFailed",
  [STEP.code]: "agentFailed",
  [STEP.fetchTask]: "exchangeFailed",
  [STEP.sendResult]: "exchangeFailed",
  [STEP.pushed]: "exchangeFailed",
  [STEP.collect]: "noChanges",
  [STEP.apply]: "applyFailed",
  [STEP.review]: "refused",
  [STEP.push]: "pushFailed",
  [STEP.qaTools]: "toolsFailed",
  [STEP.qaStart]: "exchangeFailed",
  [STEP.qaTest]: "agentFailed",
  [STEP.qaSend]: "exchangeFailed",
};

/** Same reading for the jobs of the configuration agent and of the coding agent, which have steps of their own. */
export function interpretJobRun(conclusion: string | null, jobs: Job[]): { status: "ok" } | { status: "failed"; failure: JobRunFailure } {
  const outcome = interpretTestRun(conclusion, jobs);
  if (outcome.status === "ok" || (outcome.failure !== "other" && outcome.failure !== "timedOut")) return outcome;
  const failedStep = jobs.flatMap((job) => job.steps).find((step) => step.conclusion === "failure");
  const known = failedStep ? STEP_FAILURES[failedStep.name] : undefined;
  return known ? { status: "failed", failure: known } : outcome;
}
