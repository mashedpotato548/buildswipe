import { z } from "zod";
import { WORKSPACE_NAME_MAX } from "@/features/access/validate";
import { route } from "@/server/http";
import { createOrg } from "@/server/services/orgs";

export const POST = route(
  { body: z.strictObject({ name: z.string().max(WORKSPACE_NAME_MAX * 2) }) },
  async ({ db, viewer, body }) => {
    const org = await createOrg(db, viewer, body.name);
    return { slug: org.slug };
  },
);
