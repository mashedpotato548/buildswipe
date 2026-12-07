import { z } from "zod";
import { appEnvLines } from "@/features/github/manifest";
import { githubApp } from "@/server/env";
import { AppError } from "@/server/errors";
import { GitHubError } from "@/server/github/client";
import { convertManifestCode } from "@/server/github/manifest";
import { isSameOrigin, readJsonBody, toResponse } from "@/server/http-core";

/**
 * Finishes the creation of our GitHub App for the person deploying BuildSwipe.
 * It exists only until the App is configured, and may run before sign-in is
 * set up, so there is no session: what it returns belongs to whoever holds
 * the one-time code GitHub issued to their browser. The setup page checks the
 * `state` it generated before calling this.
 */
const body = z.strictObject({ code: z.string().min(8).max(200).regex(/^[A-Za-z0-9_-]+$/) });

export async function POST(request: Request): Promise<Response> {
  try {
    if (!isSameOrigin(request)) throw new AppError("forbidden");
    // Read first: a Claude key is refused here as on every other route.
    const raw = await readJsonBody(request);
    if (githubApp()) throw new AppError("notFound");
    const parsed = body.safeParse(raw);
    if (!parsed.success) throw new AppError("invalid");
    try {
      const app = await convertManifestCode(parsed.data.code);
      return Response.json(
        { ok: true, slug: app.slug, lines: appEnvLines(app) },
        { headers: { "cache-control": "no-store" } },
      );
    } catch (error) {
      if (error instanceof GitHubError) throw new AppError("invalid");
      throw error;
    }
  } catch (error) {
    return toResponse(error);
  }
}
