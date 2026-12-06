import type { PendingDecision } from "./deck-state";

export class DecisionError extends Error {
  constructor(public readonly cause: "network" | "server") {
    super(cause);
    this.name = "DecisionError";
  }
}

/**
 * Sends one decision to the server.
 *
 * Step 1: the endpoint only checks the shape and answers. From step 7 it will
 * check the Validator role, re-apply the merge rules and talk to GitHub. The
 * `Idempotency-Key` header is already sent so that a retry can never execute
 * a decision twice.
 */
export async function sendDecision(
  decision: PendingDecision,
  options: { keepalive?: boolean } = {},
): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/demo/decisions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": decision.id,
      },
      body: JSON.stringify({
        id: decision.id,
        cardId: decision.cardId,
        action: decision.action,
        reason: decision.reason,
        note: decision.note,
      }),
      keepalive: options.keepalive ?? false,
    });
  } catch {
    throw new DecisionError("network");
  }
  if (!response.ok) throw new DecisionError("server");
}
