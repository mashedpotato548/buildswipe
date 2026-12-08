import { z } from "zod";
import { runRoute } from "@/server/run-http";
import { requestDeps } from "@/server/services/request-deps";
import { publishChanges } from "@/server/services/requests";

const body = z.strictObject({
  // Paths as git printed them on a fresh runner; each one is checked again by the service.
  files: z.array(z.string().max(1_000)).max(5_000),
  // The agent's own report, as text. Untrusted: parsed and cleaned by the service.
  report: z.string().max(40_000),
});

/**
 * Called by the publishing job of our workflow, before it pushes: may these
 * files change? If yes, the answer carries a short-lived token for that one
 * repository and the commit message.
 */
export const POST = runRoute<z.infer<typeof body>>({ body }, async ({ db, jobId, body: input }) => publishChanges(db, requestDeps(), jobId, input));
