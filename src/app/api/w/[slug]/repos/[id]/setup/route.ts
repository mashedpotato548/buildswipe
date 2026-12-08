import { z } from "zod";
import { appUrl, githubApp } from "@/server/env";
import { AppError } from "@/server/errors";
import { createGitHub } from "@/server/github/client";
import { route } from "@/server/http";
import { proposeSetup } from "@/server/services/repos";
import { requireScope } from "@/server/tenant";

/** "Propose setup": opens the pull request that adds our workflow files. */
export const POST = route<Record<string, never>, { slug: string; id: string }>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
  const config = githubApp();
  if (!config) throw new AppError("notConfigured");
  return proposeSetup(db, createGitHub(config), { slug: config.slug, url: appUrl() }, scope, params.id);
});
