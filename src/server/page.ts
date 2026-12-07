import "server-only";
import { notFound, redirect } from "next/navigation";
import { can, type Permission } from "@/features/access/roles";
import { getSession } from "./auth/session";
import { getDb } from "./db/client";
import type { Db } from "./db/types";
import { isAppError } from "./errors";
import { resolveScope, type Scope, type Viewer } from "./tenant";

/** For pages that need a signed-in person. Sends everyone else where they can become one. */
export async function requireViewer(): Promise<{ viewer: Viewer; db: Db }> {
  const session = await getSession();
  if (session.status === "ok") return { viewer: session.viewer, db: getDb() };
  if (session.status === "signedOut") redirect("/sign-in");
  // Not configured, or no verified e-mail: the home page explains.
  redirect("/");
}

/**
 * For pages inside a workspace. A workspace the viewer is not in, and a
 * section their role may not see, both answer "not found".
 */
export async function requireWorkspace(
  slug: string,
  permission?: Permission,
): Promise<{ viewer: Viewer; db: Db; scope: Scope }> {
  const { viewer, db } = await requireViewer();
  const scope = await resolveScope(db, viewer, slug);
  if (!scope) notFound();
  if (permission && !can(scope.role, permission)) notFound();
  return { viewer, db, scope };
}

/**
 * For a page that loads one thing by id: something missing, or belonging to
 * another workspace, shows the same "not found" page.
 */
export async function orNotFound<T>(loading: Promise<T>): Promise<T> {
  try {
    return await loading;
  } catch (error) {
    if (isAppError(error) && error.code === "notFound") notFound();
    throw error;
  }
}
