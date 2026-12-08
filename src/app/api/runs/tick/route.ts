import { runRoute } from "@/server/run-http";
import { requestDeps } from "@/server/services/request-deps";
import { tickRun } from "@/server/services/requests";

/** Called every few seconds by the publishing job while the preview starts: this application runs no background process of its own. */
export const POST = runRoute({}, async ({ db, jobId }) => tickRun(db, requestDeps(), jobId));
