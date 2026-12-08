import type { z } from "zod";
import { qaReportSchema } from "@/features/qa/run";
import { runRoute } from "@/server/run-http";
import { requestDeps } from "@/server/services/request-deps";
import { submitQaReport } from "@/server/services/requests";

/**
 * Called by the QA job when the tests are over: one verdict per criterion,
 * with the timed steps of its recording. Untrusted text: cleaned by the
 * service, and each claimed recording is looked up in our storage.
 */
export const POST = runRoute<z.infer<typeof qaReportSchema>>({ body: qaReportSchema }, async ({ db, jobId, body }) => submitQaReport(db, requestDeps(), jobId, body));
