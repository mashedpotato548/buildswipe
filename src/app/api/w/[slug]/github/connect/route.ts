import { cookies } from "next/headers";
import { appUrl } from "@/server/env";
import { requireGitHub } from "@/server/github";
import { route } from "@/server/http";
import { CALLBACK_PATH, INTENT_COOKIE, INTENT_SECONDS, startConnect } from "@/server/services/github-connect";
import { requireScope } from "@/server/tenant";

/** Starts "Connect GitHub": answers with the GitHub address to send the Admin to. */
export const POST = route<Record<string, never>, { slug: string }>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  const { url, intent } = startConnect(requireGitHub(), scope);
  (await cookies()).set(INTENT_COOKIE, intent, {
    httpOnly: true,
    sameSite: "lax", // sent when GitHub navigates the browser back to us
    secure: appUrl().startsWith("https://"),
    path: CALLBACK_PATH,
    maxAge: INTENT_SECONDS,
  });
  return { url };
});
