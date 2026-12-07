import { z } from "zod";
import { githubApp } from "@/server/env";
import { AppError } from "@/server/errors";
import { createGitHub } from "@/server/github/client";
import { route } from "@/server/http";
import { myClaudeLink, saveSecretName } from "@/server/services/claude-links";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

function repoId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("notFound");
  return id;
}

/** The viewer's own Claude link for this repository, polled while a test runs. */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  const config = githubApp();
  return { link: await myClaudeLink(db, config ? createGitHub(config) : null, scope, repoId(params.id)) };
});

/**
 * Saves the NAME of the GitHub secret. There is no field anywhere for the
 * token itself: a value shaped like one is refused before it gets here.
 */
export const PUT = route<{ secretName: string }, Params>(
  { body: z.strictObject({ secretName: z.string().max(80) }) },
  async ({ db, viewer, body, params }) => {
    const scope = await requireScope(db, viewer, params.slug);
    return { link: await saveSecretName(db, scope, repoId(params.id), body.secretName) };
  },
);
