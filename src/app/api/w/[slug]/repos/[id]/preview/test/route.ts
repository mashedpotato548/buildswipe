import { z } from "zod";
import { AppError } from "@/server/errors";
import { getGitHub } from "@/server/github";
import { route } from "@/server/http";
import { requireSandboxProvider } from "@/server/sandbox";
import { startTestPreview, stopRepoPreviews } from "@/server/services/previews";
import { getRepo } from "@/server/services/repos";
import { requirePermission, requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

function repoId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("notFound");
  return id;
}

/** "Test preview": starts the default branch in a sandbox with the reviewed configuration. */
export const POST = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  requirePermission(scope, "workspace.configure");
  const id = repoId(params.id);
  return { preview: await startTestPreview(db, { github: getGitHub(), sandbox: requireSandboxProvider() }, scope, id) };
});

/** "Stop": ends the test preview and deletes its sandbox. */
export const DELETE = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId(params.id));
  await stopRepoPreviews(db, requireSandboxProvider(), repo, "test");
});
