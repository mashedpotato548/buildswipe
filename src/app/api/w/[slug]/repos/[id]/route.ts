import { z } from "zod";
import { githubApp } from "@/server/env";
import { AppError } from "@/server/errors";
import { createGitHub } from "@/server/github/client";
import { route } from "@/server/http";
import { listMemberClaude } from "@/server/services/claude-links";
import { getSandboxProvider } from "@/server/sandbox";
import { stopRepoPreviews } from "@/server/services/previews";
import { disconnectRepo, getRepo, repoStatus } from "@/server/services/repos";
import { requirePermission, requireScope } from "@/server/tenant";

const params = z.uuid();
type Params = { slug: string; id: string };

function repoId(id: string): string {
  if (!params.safeParse(id).success) throw new AppError("notFound");
  return id;
}

/** The live checklist, polled by the connection screen. */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  requirePermission(scope, "workspace.configure");
  const config = githubApp();
  const status = await repoStatus(db, config ? createGitHub(config) : null, scope, repoId(params.id));
  return { status, members: await listMemberClaude(db, scope, status.id) };
});

export const DELETE = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId(params.id));
  await disconnectRepo(db, scope, repo.id);
  // Its sandboxes have no reason to live on.
  await stopRepoPreviews(db, getSandboxProvider(), repo, null);
});
