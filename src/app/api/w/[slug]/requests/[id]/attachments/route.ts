import { z } from "zod";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { requestDeps } from "@/server/services/request-deps";
import { addRequestImage, requestImages } from "@/server/services/requests";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

function requestId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("notFound");
  return id;
}

/** Links to look at the images of a request. Each works for a few minutes, for a member who may see the request. */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return requestImages(db, requestDeps(), scope, requestId(params.id));
});

const body = z.strictObject({
  name: z.string().min(1).max(300),
  contentType: z.string().max(40),
  size: z.number().int().positive(),
});

/**
 * "Add an image": the answer is a link that accepts that one file. The image
 * goes from the browser straight to the storage; it never passes through
 * this server. Type, size and number are checked by the service.
 */
export const POST = route<z.infer<typeof body>, Params>({ body }, async ({ db, viewer, params, body: input }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return addRequestImage(db, requestDeps(), scope, requestId(params.id), input);
});
