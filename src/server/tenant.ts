import { and, eq } from "drizzle-orm";
import { can, type Permission, type Role } from "@/features/access/roles";
import { memberships, orgs } from "./db/schema";
import type { DbOrTx } from "./db/types";
import { AppError } from "./errors";

/** The signed-in person, as stored in our database. */
export type Viewer = {
  readonly id: string;
  readonly email: string;
  readonly name: string | null;
};

declare const scopeBrand: unique symbol;

/**
 * Proof that `userId` is a member of `orgId` with `role`, checked in the
 * database for this request. It can only be made by `resolveScope`, and every
 * service that touches workspace data asks for one: that is how a query can
 * never forget the workspace filter, nor trust an id sent by the browser.
 */
export type Scope = {
  readonly orgId: string;
  readonly orgSlug: string;
  readonly orgName: string;
  readonly userId: string;
  readonly role: Role;
  readonly [scopeBrand]: true;
};

/** `null` when the workspace does not exist or the viewer is not a member: callers answer 404 in both cases. */
export async function resolveScope(db: DbOrTx, viewer: Viewer, slug: string): Promise<Scope | null> {
  const [row] = await db
    .select({ orgId: orgs.id, orgSlug: orgs.slug, orgName: orgs.name, role: memberships.role })
    .from(memberships)
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(and(eq(orgs.slug, slug), eq(memberships.userId, viewer.id)))
    .limit(1);
  if (!row) return null;
  return { ...row, userId: viewer.id } as Scope;
}

export async function requireScope(db: DbOrTx, viewer: Viewer, slug: string): Promise<Scope> {
  const scope = await resolveScope(db, viewer, slug);
  if (!scope) throw new AppError("notFound");
  return scope;
}

export function requirePermission(scope: Scope, permission: Permission): void {
  if (!can(scope.role, permission)) throw new AppError("forbidden");
}
