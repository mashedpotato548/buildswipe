import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { appUrl, authMode } from "./env";

/**
 * Asks Clerk to e-mail an invitation to create an account. Returns whether an
 * e-mail went out. It does not for someone who already has an account or was
 * already e-mailed: they find the invitation after signing in, and the Admin
 * is shown a link to share instead.
 *
 * The e-mail is only a courtesy. What lets someone join is our own invitation
 * row, matched to the verified address they sign in with.
 */
export async function sendInvitationEmail(email: string): Promise<boolean> {
  if (authMode() !== "clerk") return false;
  try {
    const client = await clerkClient();
    await client.invitations.createInvitation({
      emailAddress: email,
      redirectUrl: `${appUrl()}/sign-up`,
      notify: true,
    });
    return true;
  } catch {
    return false;
  }
}
