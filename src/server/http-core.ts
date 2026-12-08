import { containsClaudeCredential } from "@/lib/security/claude-credentials";
import { AppError, ERROR_STATUS, isAppError, type ErrorCode } from "./errors";

/** Request bodies are small forms; anything bigger is refused before parsing. */
export const MAX_BODY_BYTES = 16_384;

export function errorResponse(code: ErrorCode): Response {
  return Response.json({ error: code }, { status: ERROR_STATUS[code] });
}

/**
 * Refuses a state-changing request sent by another site's page while the
 * visitor is signed in here (cross-site request forgery). Browsers always say
 * where such a request comes from; a client that says nothing is not a
 * browser and carries no visitor's session.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    try {
      return host !== null && new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  const site = request.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}

/**
 * Reads a JSON object body. Throws `invalid` for anything else, and
 * `credentialRejected` when any key or value looks like a Claude credential:
 * none may ever pass through this application (PROMPT_MVP §5.1 and §7).
 */
export async function readJsonBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new AppError("invalid");
  const text = await request.text();
  if (text.length > maxBytes) throw new AppError("invalid");
  let parsed: unknown;
  try {
    parsed = text.length === 0 ? {} : JSON.parse(text);
  } catch {
    throw new AppError("invalid");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new AppError("invalid");
  if (containsClaudeCredential(parsed)) throw new AppError("credentialRejected");
  return parsed as Record<string, unknown>;
}

/** Known refusals become their status; anything else is logged without detail for the browser. */
export function toResponse(error: unknown): Response {
  if (isAppError(error)) return errorResponse(error.code);
  // The message only: never the request body, never an environment value.
  console.error("[api] unexpected error:", error instanceof Error ? `${error.name}: ${error.message}` : "unknown");
  return Response.json({ error: "server" }, { status: 500 });
}
