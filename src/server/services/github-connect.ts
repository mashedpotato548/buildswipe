import type { Db } from "../db/types";
import { appUrl } from "../env";
import { GitHubError, type GitHub } from "../github/client";
import { consumeRate, RATE_RULES } from "../rate-limit";
import { randomId, readToken, signToken } from "../secrets";
import { requirePermission, type Scope, type Viewer } from "../tenant";
import { replaceGrants } from "./repos";

/**
 * Connecting GitHub, without ever trusting an id found in a URL:
 *
 * 1. The Admin presses "Connect GitHub". We remember the intent in a signed
 *    cookie and send them to GitHub to authorize our App.
 * 2. GitHub sends them back with a one-time code. We trade it for their
 *    short-lived token, ask GitHub which repositories they ADMINISTER among
 *    those our App is installed on, store that answer for a few minutes and
 *    throw the token away.
 * 3. The Admin picks repositories from that list (services/repos.ts).
 *
 * GitHub's documentation warns that the `installation_id` it appends to the
 * return URL can be forged; this flow never reads it.
 */
export const INTENT_COOKIE = "bs_gh_intent";
export const INTENT_SECONDS = 30 * 60;
export const CALLBACK_PATH = "/api/github/callback";

type Intent = { u: string; s: string; n: string };

export function startConnect(github: GitHub, scope: Scope): { url: string; intent: string } {
  requirePermission(scope, "workspace.configure");
  const nonce = randomId();
  return {
    intent: signToken<Intent>("github-intent", { u: scope.userId, s: scope.orgSlug, n: nonce }, INTENT_SECONDS),
    url: github.authorizeUrl(
      signToken("github-connect", { n: nonce }, INTENT_SECONDS),
      `${appUrl()}${CALLBACK_PATH}`,
    ),
  };
}

export type ConnectOutcome =
  | { ok: true; slug: string; found: number }
  /** slug is known when only GitHub's part failed, so we can return to the right screen. */
  | { ok: false; slug: string | null; reason: "denied" | "failed" };

export async function completeConnect(
  db: Db,
  github: GitHub,
  viewer: Viewer,
  input: { code: string | null; state: string | null; intent: string | null; error: string | null },
  now = new Date(),
): Promise<ConnectOutcome> {
  const intent = readToken<Intent>("github-intent", input.intent, now.getTime());
  // The cookie proves this browser started the flow, as this very person.
  if (!intent || intent.u !== viewer.id || typeof intent.s !== "string") return { ok: false, slug: null, reason: "failed" };
  const slug = intent.s;
  if (input.error) return { ok: false, slug, reason: "denied" };
  // GitHub returns our state after an authorization. After an installation it
  // may not: the cookie alone then vouches for the flow, and nothing is
  // connected until the Admin picks a repository on our own screen.
  if (input.state !== null) {
    const state = readToken<{ n: string }>("github-connect", input.state, now.getTime());
    if (!state || state.n !== intent.n) return { ok: false, slug, reason: "failed" };
  }
  if (!input.code || input.code.length > 200) return { ok: false, slug, reason: "failed" };

  await consumeRate(db, `githubConnect:${viewer.id}`, RATE_RULES.githubConnect, now);
  try {
    const userToken = await github.exchangeCode(input.code);
    if (!userToken) return { ok: false, slug, reason: "failed" };
    const found = await replaceGrants(db, viewer, await github.listAdminRepos(userToken), now);
    return { ok: true, slug, found };
  } catch (error) {
    if (error instanceof GitHubError || (error instanceof Error && error.name === "TimeoutError")) {
      return { ok: false, slug, reason: "failed" };
    }
    throw error;
  }
}
