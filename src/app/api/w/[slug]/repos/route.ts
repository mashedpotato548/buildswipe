import { z } from "zod";
import { route } from "@/server/http";
import { connectRepo } from "@/server/services/repos";
import { requireScope } from "@/server/tenant";

/** Connects one of the repositories GitHub just confirmed the Admin administers. */
export const POST = route<{ grantId: string }, { slug: string }>(
  { body: z.strictObject({ grantId: z.uuid() }) },
  async ({ db, viewer, body, params }) => {
    const scope = await requireScope(db, viewer, params.slug);
    const repo = await connectRepo(db, scope, body.grantId);
    return { id: repo.id };
  },
);
