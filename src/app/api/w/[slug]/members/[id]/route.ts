import { z } from "zod";
import { ROLES } from "@/features/access/roles";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { changeMemberRole, removeMember } from "@/server/services/members";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

function memberId(params: Params): string {
  if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
  return params.id;
}

export const PATCH = route<{ role: (typeof ROLES)[number] }, Params>(
  { body: z.strictObject({ role: z.enum(ROLES) }) },
  async ({ db, viewer, body, params }) => {
    const id = memberId(params);
    const scope = await requireScope(db, viewer, params.slug);
    await changeMemberRole(db, scope, id, body.role);
  },
);

export const DELETE = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const id = memberId(params);
  const scope = await requireScope(db, viewer, params.slug);
  await removeMember(db, scope, id);
});
