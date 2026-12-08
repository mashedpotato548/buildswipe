import { runRoute } from "@/server/run-http";
import { requestDeps } from "@/server/services/request-deps";
import { markPushed } from "@/server/services/requests";

/** Called by the publishing job after its push. We read the branch on GitHub ourselves, open the draft pull request and start the preview. */
export const POST = runRoute({}, async ({ db, jobId }) => markPushed(db, requestDeps(), jobId));
