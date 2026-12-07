import "server-only";
import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { auth, currentUser } from "@clerk/nextjs/server";
import { getDb } from "../db/client";
import { authMode, databaseUrl, testAuthSecret } from "../env";
import { findUserByAuthId, upsertUser, type Identity } from "../services/users";
import type { Viewer } from "../tenant";
import { readTestSession, TEST_SESSION_COOKIE } from "./test-session";

export type Session =
  | { status: "ok"; viewer: Viewer }
  | { status: "signedOut" }
  /** Signed in, but the provider has no verified e-mail for this person yet. */
  | { status: "unverified" }
  /** Sign-in or the database is not set up on this deployment. */
  | { status: "notConfigured" };

/** Asks Clerk who this is. Only a verified primary address counts. */
async function identityFromClerk(): Promise<Identity | "unverified" | null> {
  const user = await currentUser();
  if (!user) return null;
  const primary = user.primaryEmailAddress;
  if (!primary || primary.verification?.status !== "verified") return "unverified";
  return { authId: user.id, email: primary.emailAddress, name: user.fullName };
}

async function loadSession(fresh: boolean): Promise<Session> {
  const mode = authMode();
  if (mode === "none" || !databaseUrl()) return { status: "notConfigured" };
  const db = getDb();

  if (mode === "test") {
    const secret = testAuthSecret();
    const cookie = (await cookies()).get(TEST_SESSION_COOKIE)?.value;
    const identity = secret ? readTestSession(cookie, secret) : null;
    if (!identity) return { status: "signedOut" };
    await io();
    return { status: "ok", viewer: await upsertUser(db, identity) };
  }

  const { userId } = await auth();
  if (!userId) return { status: "signedOut" };
  // What follows reads the database: always at request time, never while
  // Next.js prepares a page ahead of the click.
  await io();
  if (!fresh) {
    // The usual path: no call to the provider, one indexed read.
    const known = await findUserByAuthId(db, userId);
    if (known) return { status: "ok", viewer: known };
  }
  const identity = await identityFromClerk();
  if (identity === null) return { status: "signedOut" };
  if (identity === "unverified") return { status: "unverified" };
  return { status: "ok", viewer: await upsertUser(db, identity) };
}

/** Who is making this request. Read once per request. */
export const getSession = cache(() => loadSession(false));

/**
 * Same, but re-reads the e-mail from the provider. Used wherever the e-mail
 * itself grants something (seeing and accepting invitations), so an address
 * the person no longer owns cannot be used.
 */
export const getFreshSession = cache(() => loadSession(true));
