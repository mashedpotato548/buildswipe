import { z } from "zod";
import { runRoute } from "@/server/run-http";
import { submitRunResult } from "@/server/services/workflow-jobs";

/**
 * Called by our workflow file: the agent's answer for this one run. It is
 * data from a repository we do not trust; the service keeps it only if it
 * has exactly the shape of a preview configuration.
 */
export const POST = runRoute<Record<string, unknown>>({ body: z.record(z.string(), z.unknown()) }, async ({ db, jobId, body }) =>
  submitRunResult(db, jobId, body),
);
