import type { PendingDecision } from "./deck-state";
import type { MergeBlocker } from "./types";

export class DecisionError extends Error {
  constructor(public readonly cause: "network" | "server") {
    super(cause);
    this.name = "DecisionError";
  }
}

/**
 * What the server answered to a decision:
 * - `done`: it was carried out (or had already been, with this same id);
 * - `blocked`: the server applied the merge rules again and refused;
 * - `gone`: the card no longer waits for a decision.
 */
export type DecisionReply = { outcome: "done" } | { outcome: "blocked"; blockers: MergeBlocker[] } | { outcome: "gone" };

export type DecisionSender = (decision: PendingDecision, options: { keepalive: boolean }) => Promise<DecisionReply>;

const BLOCKER_KINDS = new Set(["checks_failing", "checks_pending", "conflict", "head_moved", "qa_failed", "github_refused"]);

function readBlockers(value: unknown): MergeBlocker[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): MergeBlocker[] => {
    if (typeof item !== "object" || item === null) return [];
    const { kind, count } = item as { kind?: unknown; count?: unknown };
    if (typeof kind !== "string" || !BLOCKER_KINDS.has(kind)) return [];
    if (kind === "qa_failed") return [{ kind, count: typeof count === "number" ? count : 1 }];
    return [{ kind } as MergeBlocker];
  });
}

/**
 * Sends one decision to `url`. The decision's id travels with it: the server
 * uses it as an idempotency key, so a decision sent twice (a retry, a page
 * closed mid-flight) is carried out once.
 */
export async function postDecision(url: string, decision: PendingDecision, extra: Record<string, unknown>, options: { keepalive: boolean }): Promise<DecisionReply> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": decision.id },
      body: JSON.stringify({ id: decision.id, action: decision.action, reason: decision.reason, note: decision.note, ...extra }),
      keepalive: options.keepalive,
    });
  } catch {
    throw new DecisionError("network");
  }
  // The card is not there any more (or never was, for this person): nothing left to decide.
  // 403: the repository's list of Validators changed while the card was on screen.
  if (response.status === 403 || response.status === 404 || response.status === 409) return { outcome: "gone" };
  if (!response.ok) throw new DecisionError("server");
  const body: unknown = await response.json().catch(() => null);
  const outcome = typeof body === "object" && body !== null ? (body as { outcome?: unknown }).outcome : null;
  if (outcome === "blocked") return { outcome, blockers: readBlockers((body as { blockers?: unknown }).blockers) };
  if (outcome === "gone") return { outcome };
  return { outcome: "done" };
}

/** The sample deck: the endpoint only checks the shape of a decision and answers. */
export const sendSampleDecision: DecisionSender = (decision, options) => postDecision("/api/demo/decisions", decision, { cardId: decision.cardId }, options);
