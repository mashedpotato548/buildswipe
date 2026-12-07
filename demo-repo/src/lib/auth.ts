// Connects the pure session token (src/lib/session.ts) to the Next.js cookie store.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionSecret } from "./env";
import {
  createSessionToken,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  verifySessionToken,
  type Session,
} from "./session";

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySessionToken(token, getSessionSecret());
}

/** For pages: returns the session, or sends the visitor to the sign-in page. */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/** Only callable from a Route Handler: Next.js cannot set cookies while rendering a page. */
export async function startSession(email: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, createSessionToken(email, getSessionSecret()), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

/** Only callable from a Route Handler, like startSession. */
export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
