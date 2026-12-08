import { z } from "zod";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { savePreviewConfig } from "@/server/services/preview-config";
import { loadPreviewPage } from "@/server/services/preview-page";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

function repoId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("notFound");
  return id;
}

/** The preview screen's data: configuration, agent run, test preview. Each read moves a starting preview one step. */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return { page: await loadPreviewPage(db, scope, repoId(params.id)) };
});

/** The review form: the CTO's corrected configuration. Its shape is checked by the service. */
export const PUT = route<{ config: unknown }, Params>(
  { body: z.strictObject({ config: z.unknown() }) },
  async ({ db, viewer, params, body }) => {
    const scope = await requireScope(db, viewer, params.slug);
    return { setup: await savePreviewConfig(db, scope, repoId(params.id), body.config) };
  },
);
