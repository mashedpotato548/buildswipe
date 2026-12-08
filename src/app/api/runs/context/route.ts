import { runRoute } from "@/server/run-http";
import { runContext } from "@/server/services/workflow-jobs";

/** Called by our workflow file from a customer's GitHub Actions: what this one run has to work on. */
export const GET = runRoute({}, async ({ db, jobId }) => runContext(db, jobId));
