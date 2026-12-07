import { z } from "zod";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { acceptInvitation } from "@/server/services/invitations";

// `fresh`: the viewer's e-mail is what grants the invitation, so it is re-read from the sign-in provider.
export const POST = route<Record<string, never>, { id: string }>({ fresh: true }, async ({ db, viewer, params }) => {
  if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
  const slug = await acceptInvitation(db, viewer, params.id);
  return { slug };
});
