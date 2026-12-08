import "server-only";
import type { z } from "zod";
import { getFreshSession, getSession } from "./auth/session";
import { getDb } from "./db/client";
import type { Db } from "./db/types";
import { AppError } from "./errors";
import { isSameOrigin, readJsonBody, toResponse } from "./http-core";
import type { Viewer } from "./tenant";

type Handler<Body, Params> = (context: {
  request: Request;
  viewer: Viewer;
  db: Db;
  body: Body;
  params: Params;
}) => Promise<Record<string, unknown> | Response | void>;

/**
 * Every state-changing route is built with this, so none can forget a step:
 * same-origin check, body size and credential guard, sign-in, input shape.
 * What the signed-in person may do is then decided by the service called.
 */
export function route<Body = Record<string, never>, Params = Record<string, never>>(
  spec: {
    body?: z.ZodType<Body>;
    /** Re-read the e-mail from the sign-in provider (routes where the e-mail grants access). */
    fresh?: boolean;
  },
  handler: Handler<Body, Params>,
) {
  return async (request: Request, segment: { params: Promise<Params> }): Promise<Response> => {
    try {
      if (!isSameOrigin(request)) throw new AppError("forbidden");
      const raw = await readJsonBody(request);

      const session = await (spec.fresh ? getFreshSession() : getSession());
      if (session.status === "notConfigured") throw new AppError("notConfigured");
      if (session.status !== "ok") throw new AppError("unauthenticated");

      let body = {} as Body;
      if (spec.body) {
        const parsed = spec.body.safeParse(raw);
        if (!parsed.success) throw new AppError("invalid");
        body = parsed.data;
      }
      const result = await handler({
        request,
        viewer: session.viewer,
        db: getDb(),
        body,
        params: await segment.params,
      });
      // A file to download (the audit export) is the handler's own response; everything else is JSON.
      if (result instanceof Response) return result;
      return Response.json({ ok: true, ...result });
    } catch (error) {
      return toResponse(error);
    }
  };
}
