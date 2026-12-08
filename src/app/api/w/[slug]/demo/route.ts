import { z } from "zod";
import { route } from "@/server/http";
import { setDemo } from "@/server/services/orgs";
import { requireScope } from "@/server/tenant";

type Params = { slug: string };

const body = z.strictObject({ on: z.boolean() });

/** "Load demo data" (PROMPT_MVP §6.13): Admin only, checked in the service. */
export const POST = route<z.infer<typeof body>, Params>({ body }, async ({ db, viewer, params, body }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return { demo: await setDemo(db, scope, body.on) };
});
