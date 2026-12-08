import { route } from "@/server/http";
import { listCards } from "@/server/services/cards";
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
  return { cards: await listCards(db, requestDeps(), scope) };
});
