import { z } from "zod";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { removePreviewValue, setPreviewValue } from "@/server/services/preview-config";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

function repoId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("notFound");
  return id;
}

const name = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);

/**
 * One TEST value for the preview. It is encrypted before it is stored and
 * never sent back: the answer only says which names have a value. A value
 * that looks like a Claude credential is refused by the route guard.
 */
export const PUT = route<{ name: string; value: string }, Params>(
  { body: z.strictObject({ name, value: z.string().min(1).max(4000) }) },
  async ({ db, viewer, params, body }) => {
    const scope = await requireScope(db, viewer, params.slug);
    return { setup: await setPreviewValue(db, scope, repoId(params.id), body) };
  },
);

export const DELETE = route<{ name: string }, Params>({ body: z.strictObject({ name }) }, async ({ db, viewer, params, body }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return { setup: await removePreviewValue(db, scope, repoId(params.id), body.name) };
});
