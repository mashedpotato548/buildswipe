import { getDb } from "@/server/db/client";
import { githubApp } from "@/server/env";
import { createGitHub } from "@/server/github/client";
import { isValidSignature } from "@/server/github/signature";
import { handleDelivery } from "@/server/services/github-webhooks";
import { requestDeps } from "@/server/services/request-deps";

/**
 * GitHub's webhooks. Not a browser route: there is no session and no origin
 * to check. The proof of origin is the signature GitHub computes over the
 * exact bytes of the body with our webhook secret (PROMPT_MVP §7), verified
 * before a single byte is parsed.
 */
const MAX_BYTES = 5 * 1024 * 1024;
const answer = (status: number, result: string) => Response.json({ result }, { status });

export async function POST(request: Request): Promise<Response> {
  const config = githubApp();
  if (!config) return answer(503, "notConfigured");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return answer(413, "tooLarge");
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return answer(413, "tooLarge");
  if (!isValidSignature(config.webhookSecret, raw, request.headers.get("x-hub-signature-256"))) {
    return answer(401, "badSignature");
  }
  const id = request.headers.get("x-github-delivery");
  const event = request.headers.get("x-github-event");
  if (!id || id.length > 100 || !event) return answer(400, "invalid");
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return answer(400, "invalid");
  }
  try {
    return answer(200, await handleDelivery(getDb(), createGitHub(config), { id, event, payload }, new Date(), requestDeps()));
  } catch (error) {
    // No detail in the answer; GitHub will redeliver.
    console.error("[github] webhook failed:", error instanceof Error ? `${error.name}: ${error.message}` : "unknown");
    return answer(500, "error");
  }
}
