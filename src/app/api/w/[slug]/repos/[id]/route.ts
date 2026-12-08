import { z } from "zod";
import { githubApp } from "@/server/env";
import { AppError } from "@/server/errors";
import { createGitHub } from "@/server/github/client";
import { route } from "@/server/http";
import { listMemberClaude } from "@/server/services/claude-links";
import { getSandboxProvider } from "@/server/sandbox";
import { stopRepoPreviews } from "@/server/services/previews";
import { MAX_PATTERNS } from "@/features/requests/protected";
import { MAX_REPO_VALIDATORS, MERGE_METHODS, QA_NOTES_MAX } from "@/features/repos/settings";
import { updateRepoSettings } from "@/server/services/repo-settings";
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

const settings = z.strictObject({
  protectedPaths: z.array(z.string().max(200)).max(MAX_PATTERNS * 2),
  maxDiffLines: z.number().int(),
  mergeMethod: z.enum(MERGE_METHODS),
  qaEnabled: z.boolean(),
  qaNotes: z.string().max(QA_NOTES_MAX * 2),
  validatorIds: z.array(z.uuid()).max(MAX_REPO_VALIDATORS).nullable(),
});

/** Saves the repository's rules (PROMPT_MVP §6.10). The service checks the Admin role and every value. */
export const PATCH = route<z.infer<typeof settings>, Params>({ body: settings }, async ({ db, viewer, params, body }) => {
  const scope = await requireScope(db, viewer, params.slug);
  await updateRepoSettings(db, scope, repoId(params.id), body);
});

export const DELETE = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId(params.id));
  await disconnectRepo(db, scope, repo.id);
  // Its sandboxes have no reason to live on.
  await stopRepoPreviews(db, getSandboxProvider(), repo, null);
});
