import { z } from "zod";
import { AppError } from "@/server/errors";
import { requireGitHub } from "@/server/github";
import { route } from "@/server/http";
import { startConfigJob } from "@/server/services/workflow-jobs";
import { requireScope } from "@/server/tenant";

/** "Set up preview" and "Ask the agent to fix": starts the configuration agent in the repository's GitHub Actions. */
export const POST = route<{ fix?: boolean }, { slug: string; id: string }>(
  { body: z.strictObject({ fix: z.boolean().optional() }) },
  async ({ db, viewer, params, body }) => {
    const scope = await requireScope(db, viewer, params.slug);
    if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
    return { job: await startConfigJob(db, requireGitHub(), scope, params.id, { fix: body.fix === true }) };
  },
);
