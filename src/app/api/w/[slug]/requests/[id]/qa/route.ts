import { z } from "zod";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { requestDeps } from "@/server/services/request-deps";
import { requestQaMedia } from "@/server/services/requests";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

/**
 * Links to the recordings of a request's tests, for the player. Each link
 * works for a few minutes and is handed only to a member who may see the
 * request (PROMPT_MVP §7).
 */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
  return requestQaMedia(db, requestDeps(), scope, params.id);
});
