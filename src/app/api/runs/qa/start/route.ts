import { runRoute } from "@/server/run-http";
import { requestDeps } from "@/server/services/request-deps";
import { openQaPreview } from "@/server/services/qa";

/**
 * Called by the QA job just before it starts the browser: the preview of its
 * request is woken and kept awake, and the answer carries a link that opens
 * it once. A run token opens the preview of its own request, nothing else.
 */
export const POST = runRoute({}, async ({ db, jobId }) => openQaPreview(db, requestDeps(), jobId));
