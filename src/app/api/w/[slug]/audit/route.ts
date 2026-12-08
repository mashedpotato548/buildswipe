import { route } from "@/server/http";
import { listAudit } from "@/server/services/audit";
import { requireScope } from "@/server/tenant";

type Params = { slug: string };

/** One page of the workspace's audit log (PROMPT_MVP §6.12), for the people who may read it. */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params, request }) => {
  const scope = await requireScope(db, viewer, params.slug);
  const before = new URL(request.url).searchParams.get("before");
  return listAudit(db, scope, before && before.length <= 80 ? before : null);
});
