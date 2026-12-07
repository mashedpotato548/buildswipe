import { z } from "zod";
import { ROLES } from "@/features/access/roles";
import { EMAIL_MAX } from "@/features/access/validate";
import { sendInvitationEmail } from "@/server/invitation-email";
import { route } from "@/server/http";
import { inviteMember } from "@/server/services/invitations";
import { requireScope } from "@/server/tenant";

export const POST = route<{ email: string; role: (typeof ROLES)[number] }, { slug: string }>(
  { body: z.strictObject({ email: z.string().max(EMAIL_MAX + 20), role: z.enum(ROLES) }) },
  async ({ db, viewer, body, params }) => {
    const scope = await requireScope(db, viewer, params.slug);
    const invitation = await inviteMember(db, scope, body);
    // Best effort: the invitation exists whether or not an e-mail could be sent.
    const emailed = await sendInvitationEmail(invitation.email);
    return { id: invitation.id, emailed };
  },
);
