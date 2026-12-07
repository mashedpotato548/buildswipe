import { z } from "zod";
import { route } from "@/server/http";
import { revokeInvitation } from "@/server/services/invitations";
import { requireScope } from "@/server/tenant";
import { AppError } from "@/server/errors";

export const DELETE = route<Record<string, never>, { slug: string; id: string }>({}, async ({ db, viewer, params }) => {
  if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
  const scope = await requireScope(db, viewer, params.slug);
  await revokeInvitation(db, scope, params.id);
});
