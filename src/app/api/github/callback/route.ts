import { cookies } from "next/headers";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUrl, githubApp } from "@/server/env";
import { isAppError } from "@/server/errors";
import { createGitHub } from "@/server/github/client";
import { containsClaudeCredential } from "@/lib/security/claude-credentials";
import { completeConnect, INTENT_COOKIE } from "@/server/services/github-connect";

/**
 * Where GitHub sends the Admin's browser back after "Connect GitHub" or after
 * installing our App. A navigation, not an API call: it always answers with a
 * redirect to one of our own screens. It reads `code`, `state` and `error`
 * only; `installation_id` is deliberately ignored (it can be forged).
 */
const to = (path: string) => Response.redirect(`${appUrl()}${path}`, 303);

export async function GET(request: Request): Promise<Response> {
  const config = githubApp();
  if (!config) return to("/");
  const session = await getSession();
  if (session.status !== "ok") return to(session.status === "signedOut" ? "/sign-in" : "/");

  const query = new URL(request.url).searchParams;
  // Like every door of the app: nothing shaped like a Claude key gets in, even in an address.
  if (containsClaudeCredential([...query.values()])) return to("/");
  const jar = await cookies();
  try {
    const outcome = await completeConnect(getDb(), createGitHub(config), session.viewer, {
      code: query.get("code"),
      state: query.get("state"),
      error: query.get("error"),
      intent: jar.get(INTENT_COOKIE)?.value ?? null,
    });
    if (!outcome.slug) return to("/");
    const base = `/w/${encodeURIComponent(outcome.slug)}/repos`;
    if (!outcome.ok) return to(`${base}?github=${outcome.reason}`);
    return to(`${base}?github=${outcome.found > 0 ? "choose" : "none"}`);
  } catch (error) {
    if (!isAppError(error)) {
      console.error("[github] callback failed:", error instanceof Error ? `${error.name}: ${error.message}` : "unknown");
    }
    return to("/");
  }
}
