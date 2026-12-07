import { and, asc, eq, gt, isNull } from "drizzle-orm";
import type { Role } from "@/features/access/roles";
import { isEmail, normalizeEmail } from "@/features/access/validate";
import { invitations, memberships, orgs, users } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { consumeRate, RATE_RULES } from "../rate-limit";
import { requirePermission, type Scope, type Viewer } from "../tenant";
import { recordAudit } from "./audit";

export const INVITATION_DAYS = 14;

export type PendingInvitation = {
  id: string;
  email: string;
  role: Role;
  createdAt: Date;
  expiresAt: Date;
};

const open = and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt));

/** Invitations of this workspace that can still be accepted. */
export async function listInvitations(db: DbOrTx, scope: Scope, now = new Date()): Promise<PendingInvitation[]> {
  requirePermission(scope, "team.manage");
  return db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      createdAt: invitations.createdAt,
      expiresAt: invitations.expiresAt,
    })
    .from(invitations)
    .where(and(eq(invitations.orgId, scope.orgId), open, gt(invitations.expiresAt, now)))
    .orderBy(asc(invitations.createdAt));
}

/** Invites an address with a role. Inviting the same address again replaces the earlier invitation. */
export async function inviteMember(
  db: Db,
  scope: Scope,
  input: { email: string; role: Role },
  now = new Date(),
): Promise<PendingInvitation> {
  requirePermission(scope, "team.manage");
  const email = normalizeEmail(input.email);
  if (!isEmail(email)) throw new AppError("invalid");
  await consumeRate(db, `invite:${scope.orgId}`, RATE_RULES.invite, now);

  return db.transaction(async (tx) => {
    const [member] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.orgId, scope.orgId), eq(users.email, email)))
      .limit(1);
    if (member) throw new AppError("alreadyMember");

    await tx
      .update(invitations)
      .set({ revokedAt: now })
      .where(and(eq(invitations.orgId, scope.orgId), eq(invitations.email, email), open));

    const expiresAt = new Date(now.getTime() + INVITATION_DAYS * 86_400_000);
    const [created] = await tx
      .insert(invitations)
      .values({ orgId: scope.orgId, email, role: input.role, invitedBy: scope.userId, createdAt: now, expiresAt })
      .returning();
    if (!created) throw new AppError("conflict");
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "member.invited",
      detail: { email, role: input.role },
    });
    return {
      id: created.id,
      email: created.email,
      role: created.role,
      createdAt: created.createdAt,
      expiresAt: created.expiresAt,
    };
  });
}

export async function revokeInvitation(db: Db, scope: Scope, invitationId: string, now = new Date()): Promise<void> {
  requirePermission(scope, "team.manage");
  await db.transaction(async (tx) => {
    const [revoked] = await tx
      .update(invitations)
      .set({ revokedAt: now })
      .where(and(eq(invitations.id, invitationId), eq(invitations.orgId, scope.orgId), open))
      .returning({ email: invitations.email });
    if (!revoked) throw new AppError("notFound");
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "invitation.revoked",
      detail: { email: revoked.email },
    });
  });
}

export type ReceivedInvitation = { id: string; orgName: string; role: Role; expiresAt: Date };

/**
 * Invitations waiting for the viewer. The only key is the viewer's own
 * verified e-mail address, so nobody can accept an invitation sent to
 * someone else, even knowing its id.
 */
export async function listInvitationsFor(db: DbOrTx, viewer: Viewer, now = new Date()): Promise<ReceivedInvitation[]> {
  return db
    .select({ id: invitations.id, orgName: orgs.name, role: invitations.role, expiresAt: invitations.expiresAt })
    .from(invitations)
    .innerJoin(orgs, eq(orgs.id, invitations.orgId))
    .where(and(eq(invitations.email, viewer.email), open, gt(invitations.expiresAt, now)))
    .orderBy(asc(invitations.createdAt));
}

/** Joins the workspace with the invited role. Returns the workspace's slug. */
export async function acceptInvitation(db: Db, viewer: Viewer, invitationId: string, now = new Date()): Promise<string> {
  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .select({ id: invitations.id, orgId: invitations.orgId, role: invitations.role })
      .from(invitations)
      .where(
        and(
          eq(invitations.id, invitationId),
          eq(invitations.email, viewer.email),
          open,
          gt(invitations.expiresAt, now),
        ),
      )
      .limit(1)
      .for("update");
    if (!invitation) throw new AppError("notFound");

    const [joined] = await tx
      .insert(memberships)
      .values({ orgId: invitation.orgId, userId: viewer.id, role: invitation.role })
      .onConflictDoNothing({ target: [memberships.orgId, memberships.userId] })
      .returning({ id: memberships.id });
    await tx.update(invitations).set({ acceptedAt: now }).where(eq(invitations.id, invitation.id));
    if (joined) {
      await recordAudit(tx, {
        orgId: invitation.orgId,
        actorId: viewer.id,
        action: "member.joined",
        detail: { role: invitation.role },
      });
    }
    const [org] = await tx.select({ slug: orgs.slug }).from(orgs).where(eq(orgs.id, invitation.orgId)).limit(1);
    if (!org) throw new AppError("notFound");
    return org.slug;
  });
}
