import { REJECT_REASONS } from "@/features/deck/types";
import { containsClaudeCredential } from "@/lib/security/claude-credentials";

/**
 * Sample-data endpoint for step 1. It validates the shape of a decision and
 * answers; it does not touch GitHub and stores nothing.
 *
 * Replaced in step 7 by the real endpoint (Validator role check, merge rules
 * re-applied on the server, idempotency by key, audit log).
 */

const ACTIONS = new Set(["merge", "reject", "changes"]);
const REASONS = new Set<string>(REJECT_REASONS);
const MAX_NOTE = 2_000;

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "invalid_body" }, { status: 400 });
  }
  // No Claude credential ever passes through our application (PROMPT_MVP §5.1).
  if (containsClaudeCredential(body)) {
    return Response.json({ error: "credential_not_allowed" }, { status: 400 });
  }
  const { id, cardId, action, reason, note } = body as Record<string, unknown>;

  if (typeof id !== "string" || id.length < 8 || id.length > 64) {
    return Response.json({ error: "invalid_id" }, { status: 400 });
  }
  if (request.headers.get("idempotency-key") !== id) {
    return Response.json({ error: "idempotency_key_mismatch" }, { status: 400 });
  }
  if (typeof cardId !== "string" || cardId.length === 0 || cardId.length > 64) {
    return Response.json({ error: "invalid_card" }, { status: 400 });
  }
  if (typeof action !== "string" || !ACTIONS.has(action)) {
    return Response.json({ error: "invalid_action" }, { status: 400 });
  }
  if (reason !== undefined && (typeof reason !== "string" || !REASONS.has(reason))) {
    return Response.json({ error: "invalid_reason" }, { status: 400 });
  }
  if (note !== undefined && (typeof note !== "string" || note.length > MAX_NOTE)) {
    return Response.json({ error: "invalid_note" }, { status: 400 });
  }
  const hasNote = typeof note === "string" && note.trim().length > 0;
  if (action === "reject" && !reason && !hasNote) {
    return Response.json({ error: "reason_required" }, { status: 422 });
  }
  if (action === "changes" && !hasNote) {
    return Response.json({ error: "note_required" }, { status: 422 });
  }

  return Response.json({ ok: true, id });
}
