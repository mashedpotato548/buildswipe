import { runRoute } from "@/server/run-http";
import { requestDeps } from "@/server/services/request-deps";
import { runTask } from "@/server/services/requests";

/** Called by our workflow file from a customer's GitHub Actions: what this one run has to work on. */
export const GET = runRoute({}, async ({ db, jobId }) => runTask(db, requestDeps(), jobId));
