import "server-only";
import { connection } from "next/server";
import type { z } from "zod";
import { getDb } from "./db/client";
import type { Db } from "./db/types";
import { AppError } from "./errors";
import { readJsonBody, toResponse } from "./http-core";
import { readRunToken } from "./services/workflow-jobs";

/** A configuration with sixty variables and their notes fits well under this. */
const MAX_RUN_BODY_BYTES = 65_536;

type RunHandler<Body> = (context: { db: Db; jobId: string; body: Body }) => Promise<Record<string, unknown> | void>;

/**
 * The door for our workflow files running in a customer's GitHub Actions.
 * No browser session here: the caller proves itself with the run token we
 * gave that one run (signed, short-lived, tied to one job). The body goes
 * through the same size limit and Claude-credential guard as every route.
 */
export function runRoute<Body = Record<string, never>>(spec: { body?: z.ZodType<Body> }, handler: RunHandler<Body>) {
  return async (request: Request): Promise<Response> => {
    // A GET route without a dynamic segment is tried at build time; this tells
    // Next.js that the answer always depends on the request.
    await connection();
    try {
      // The body first: a Claude credential is refused whoever sends it.
      const raw = await readJsonBody(request, MAX_RUN_BODY_BYTES);
      const header = request.headers.get("authorization") ?? "";
      const jobId = readRunToken(header.startsWith("Bearer ") ? header.slice(7).trim() : null);
      if (!jobId) throw new AppError("unauthenticated");
      let body = {} as Body;
      if (spec.body) {
        const parsed = spec.body.safeParse(raw);
        if (!parsed.success) throw new AppError("invalid");
        body = parsed.data;
      }
      const result = await handler({ db: getDb(), jobId, body });
      return Response.json({ ok: true, ...result });
    } catch (error) {
      return toResponse(error);
    }
  };
}
