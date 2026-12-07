import { and, asc, eq } from "drizzle-orm";
import { checkRoleChange, type Role } from "@/features/access/roles";
import { memberships, users } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { requirePermission, type Scope } from "../tenant";
import { recordAudit } from "./audit";

export type Member = {
  membershipId: string;
  userId: string;
  name: string | null;
  email: string;
  role: Role;
  joinedAt: Date;
};

export async function listMembers(db: DbOrTx, scope: Scope): Promise<Member[]> {
  requirePermission(scope, "team.view");
  return db
    .select({
      membershipId: memberships.id,
      userId: users.id,
      name: users.name,
      email: users.email,
      role: memberships.role,
      joinedAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.orgId, scope.orgId))
    .orderBy(asc(memberships.createdAt));
}

/**
 * Locks the workspace's memberships, then finds the target *inside this
 * workspace*. A membership id from another workspace is simply not found.
 */
async function lockTarget(tx: DbOrTx, scope: Scope, membershipId: string) {
  const rows = await tx
    .select({ id: memberships.id, userId: memberships.userId, role: memberships.role })
    .from(memberships)
    .where(eq(memberships.orgId, scope.orgId))
    .for("update");
  const target = rows.find((row) => row.id === membershipId);
  if (!target) throw new AppError("notFound");
  return { target, adminCount: rows.filter((row) => row.role === "admin").length };
}

export async function changeMemberRole(db: Db, scope: Scope, membershipId: string, role: Role): Promise<void> {
  requirePermission(scope, "team.manage");
  await db.transaction(async (tx) => {
    const { target, adminCount } = await lockTarget(tx, scope, membershipId);
    const verdict = checkRoleChange({ currentRole: target.role, nextRole: role, adminCount });
    if (!verdict.ok) {
      if (verdict.reason === "sameRole") return;
      throw new AppError("lastAdmin");
    }
    await tx
      .update(memberships)
      .set({ role })
      .where(and(eq(memberships.id, target.id), eq(memberships.orgId, scope.orgId)));
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "member.roleChanged",
      detail: { member: target.userId, from: target.role, to: role },
    });
  });
}

export async function removeMember(db: Db, scope: Scope, membershipId: string): Promise<void> {
  requirePermission(scope, "team.manage");
  await db.transaction(async (tx) => {
    const { target, adminCount } = await lockTarget(tx, scope, membershipId);
    const verdict = checkRoleChange({ currentRole: target.role, nextRole: null, adminCount });
    if (!verdict.ok) throw new AppError("lastAdmin");
    await tx
      .delete(memberships)
      .where(and(eq(memberships.id, target.id), eq(memberships.orgId, scope.orgId)));
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "member.removed",
      detail: { member: target.userId, role: target.role },
    });
  });
}
