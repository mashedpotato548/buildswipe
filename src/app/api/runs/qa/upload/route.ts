import { z } from "zod";
import { MAX_QA_CRITERIA } from "@/features/qa/run";
import { runRoute } from "@/server/run-http";
import { requestDeps } from "@/server/services/request-deps";
import { qaUploadTicket } from "@/server/services/qa";

const body = z.strictObject({
  index: z.number().int().min(0).max(MAX_QA_CRITERIA - 1),
  kind: z.enum(["video", "poster"]),
});

/**
 * Called by the QA job for each recording: a link that accepts that one file
 * (a video or its still picture, of a limited size) for a few minutes. The
 * path is built by us from the run's ids; the job chooses nothing.
 */
export const POST = runRoute<z.infer<typeof body>>({ body }, async ({ db, jobId, body: input }) => qaUploadTicket(db, requestDeps().storage, jobId, input));
