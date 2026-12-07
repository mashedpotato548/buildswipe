import { z } from "zod";
import { AppError } from "@/server/errors";
import { requireGitHub } from "@/server/github";
import { route } from "@/server/http";
import { runClaudeTest } from "@/server/services/claude-links";
import { requireScope } from "@/server/tenant";

/** "Run a test": a dry run inside the repository's own GitHub Actions. */
export const POST = route<Record<string, never>, { slug: string; id: string }>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
  return { link: await runClaudeTest(db, requireGitHub(), scope, params.id) };
});
