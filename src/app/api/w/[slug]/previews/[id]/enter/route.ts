import { z } from "zod";
import { AppError } from "@/server/errors";
import { getGitHub } from "@/server/github";
import { route } from "@/server/http";
import { requireSandboxProvider } from "@/server/sandbox";
import { enterPreview } from "@/server/services/previews";
import { requireScope } from "@/server/tenant";

/**
 * A member opens a preview. Membership is checked here, on our server; the
 * answer is a link to the sandbox's gate that works once, for one minute.
 */
export const POST = route<Record<string, never>, { slug: string; id: string }>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
  return { entry: await enterPreview(db, { github: getGitHub(), sandbox: requireSandboxProvider() }, scope, params.id) };
});
