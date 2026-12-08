/**
 * The life of a request (PROMPT_MVP §6.8). This is the only place that says
 * which state may follow which: every service goes through `next`, and an
 * event that does not apply to the current state changes nothing, which is
 * what makes a webhook received twice harmless.
 */

export const STATES = [
  "draft",
  "spec_ready",
  "building",
  "preview_starting",
  "qa_running",
  "ready_for_requester",
  "awaiting_validator",
  "merged",
  "rejected",
  "changes_requested",
  "failed",
] as const;
export type RequestState = (typeof STATES)[number];

export type RequestEvent =
  | { type: "specWritten" } // the sheet exists (written by the AI or by hand)
  | { type: "confirmed" } // the Requester confirmed the sheet
  | { type: "pushed"; preview: boolean; qa: boolean } // the agent's commit is on the branch
  | { type: "previewHealthy"; qa: boolean }
  | { type: "previewFailed" }
  | { type: "qaFinished" }
  | { type: "qaRetried" } // a person starts the tests again on the same commit
  | { type: "buildFailed" }
  | { type: "changeAsked" } // the Requester wants something else, or a fix after QA
  | { type: "sentToValidator" }
  | { type: "merged" }
  | { type: "rejected" }
  | { type: "validatorAskedChanges" }
  | { type: "retried" } // a person relaunches the agent after a failed build
  | { type: "previewRetried" } // a person restarts a preview that failed to start
  | { type: "pullClosed" } // the pull request was closed on GitHub, outside BuildSwipe
  | { type: "pullMerged" }; // a person merged the pull request on GitHub itself

export function isRequestState(value: unknown): value is RequestState {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

/** The state after `event`, or `null` when the event does not apply (and must change nothing). */
export function next(state: RequestState, event: RequestEvent): RequestState | null {
  switch (event.type) {
    case "specWritten":
      return state === "draft" || state === "spec_ready" ? "spec_ready" : null;
    case "confirmed":
      return state === "spec_ready" ? "building" : null;
    case "pushed":
      if (state !== "building") return null;
      return event.preview ? "preview_starting" : "ready_for_requester";
    case "previewHealthy":
      if (state !== "preview_starting") return null;
      return event.qa ? "qa_running" : "ready_for_requester";
    case "previewFailed":
      return state === "preview_starting" ? "failed" : null;
    case "qaFinished":
      return state === "qa_running" ? "ready_for_requester" : null;
    case "qaRetried":
      return state === "ready_for_requester" ? "qa_running" : null;
    case "buildFailed":
      return state === "building" ? "failed" : null;
    case "changeAsked":
      return state === "ready_for_requester" || state === "changes_requested" ? "building" : null;
    case "sentToValidator":
      return state === "ready_for_requester" ? "awaiting_validator" : null;
    case "merged":
      return state === "awaiting_validator" ? "merged" : null;
    case "rejected":
      return state === "awaiting_validator" ? "rejected" : null;
    case "validatorAskedChanges":
      return state === "awaiting_validator" ? "changes_requested" : null;
    case "retried":
      return state === "failed" ? "building" : null;
    case "previewRetried":
      return state === "failed" ? "preview_starting" : null;
    case "pullClosed":
      // Someone closed the pull request on GitHub: nothing is left to review or merge.
      return hasPull(state) ? "rejected" : null;
    case "pullMerged":
      // GitHub says the code is in. That was a person with write access there, never our agent:
      // the agent holds no token that can merge. The request says what is true.
      return hasPull(state) ? "merged" : null;
  }
}

/** States in which a request may have an open pull request on GitHub. */
function hasPull(state: RequestState): boolean {
  return isOpen(state) && state !== "draft" && state !== "spec_ready";
}

/**
 * The only two events that end in `merged`: a Validator's decision in
 * BuildSwipe, or GitHub reporting that a person merged the pull request there.
 */
export const MERGING_EVENTS: readonly RequestEvent["type"][] = ["merged", "pullMerged"];

/** Nothing more will happen to a request in one of these states. */
export const FINAL: readonly RequestState[] = ["merged", "rejected"];

export function isOpen(state: RequestState): boolean {
  return !FINAL.includes(state);
}

/** States in which an agent, a sandbox or a test is at work and the screen should keep asking. */
export function isBusy(state: RequestState): boolean {
  return state === "building" || state === "preview_starting" || state === "qa_running";
}

/** The simple word the Requester sees (PROMPT_MVP §4, point 6). */
export type RequesterStage = "preparing" | "building" | "startingPreview" | "testing" | "ready" | "withValidator" | "merged" | "rejected" | "changes" | "failed";

export function requesterStage(state: RequestState): RequesterStage {
  switch (state) {
    case "draft":
    case "spec_ready":
      return "preparing";
    case "building":
      return "building";
    case "preview_starting":
      return "startingPreview";
    case "qa_running":
      return "testing";
    case "ready_for_requester":
      return "ready";
    case "awaiting_validator":
      return "withValidator";
    case "merged":
      return "merged";
    case "rejected":
      return "rejected";
    case "changes_requested":
      return "changes";
    case "failed":
      return "failed";
  }
}
