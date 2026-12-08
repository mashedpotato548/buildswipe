import { z } from "zod";
import { can } from "@/features/access/roles";
import { SPEC_LIMITS } from "@/features/requests/spec";
import { route } from "@/server/http";
import { requestDeps } from "@/server/services/request-deps";
import { createRequest, listRequests, requestOptions } from "@/server/services/requests";
import { requireScope } from "@/server/tenant";

type Params = { slug: string };

/** The requests this person may see, and the repositories they can ask on. */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return { requests: await listRequests(db, scope), repos: can(scope.role, "request.create") ? await requestOptions(db, scope, requestDeps().github) : [] };
});

const createBody = z.strictObject({
  repoId: z.uuid(),
  // The person's own words: untrusted text, kept as data everywhere it goes.
  text: z.string().min(3).max(SPEC_LIMITS.text),
});

/** A Requester describes what they want. The answer is the request with its sheet, ready to correct and confirm. */
export const POST = route<z.infer<typeof createBody>, Params>({ body: createBody }, async ({ db, viewer, params, body }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return { request: await createRequest(db, requestDeps(), scope, body) };
});
