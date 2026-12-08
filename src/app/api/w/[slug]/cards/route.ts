import { route } from "@/server/http";
import { listCards } from "@/server/services/cards";
import { demoStamp } from "@/server/services/orgs";
import { requestDeps } from "@/server/services/request-deps";
import { requireScope } from "@/server/tenant";

type Params = { slug: string };

/**
 * The cards waiting for a decision (PROMPT_MVP §6.9), for the people who
 * review. The deck asks again every few seconds: each look also reads GitHub
 * again for the cards whose checks may have moved.
 */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  // `demo`: when sample cards were loaded (PROMPT_MVP §6.13). The deck adds them itself; they are never real cards.
  return { cards: await listCards(db, requestDeps(), scope), demo: await demoStamp(db, scope) };
});
