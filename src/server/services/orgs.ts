import { asc, eq } from "drizzle-orm";
import type { Role } from "@/features/access/roles";
import { cleanWorkspaceName, slugify, WORKSPACE_NAME_MAX } from "@/features/access/validate";
import { memberships, orgs } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { consumeRate, RATE_RULES } from "../rate-limit";
import { requirePermission, type Scope, type Viewer } from "../tenant";
import { recordAudit } from "./audit";

export type OrgSummary = { id: string; slug: string; name: string; role: Role };

/** Workspaces the viewer belongs to, oldest membership first. */
export async function listOrgsFor(db: DbOrTx, viewer: Viewer): Promise<OrgSummary[]> {
  return db
    .select({ id: orgs.id, slug: orgs.slug, name: orgs.name, role: memberships.role })
    .from(memberships)
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(eq(memberships.userId, viewer.id))
    .orderBy(asc(memberships.createdAt));
}

async function freeSlug(db: DbOrTx, base: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const [taken] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, candidate)).limit(1);
    if (!taken) return candidate;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

/** Creates a workspace; its creator becomes the first Admin. */
export async function createOrg(db: Db, viewer: Viewer, rawName: string, now = new Date()): Promise<OrgSummary> {
  const name = cleanWorkspaceName(rawName);
  if (name.length < 2 || name.length > WORKSPACE_NAME_MAX) throw new AppError("invalid");
  await consumeRate(db, `createWorkspace:${viewer.id}`, RATE_RULES.createWorkspace, now);

  return db.transaction(async (tx) => {
    const slug = await freeSlug(tx, slugify(name));
    const [org] = await tx.insert(orgs).values({ slug, name, createdBy: viewer.id }).returning();
    if (!org) throw new AppError("conflict");
    await tx.insert(memberships).values({ orgId: org.id, userId: viewer.id, role: "admin" });
    await recordAudit(tx, { orgId: org.id, actorId: viewer.id, action: "workspace.created", detail: { name } });
    return { id: org.id, slug: org.slug, name: org.name, role: "admin" as const };
  });
}

/** When the sample cards were loaded into this workspace's deck (milliseconds), or `null` when demo mode is off. */
export async function demoStamp(db: DbOrTx, scope: Scope): Promise<number | null> {
  const [org] = await db.select({ demoAt: orgs.demoAt }).from(orgs).where(eq(orgs.id, scope.orgId)).limit(1);
  return org?.demoAt?.getTime() ?? null;
}

/**
 * "Load demo data" (PROMPT_MVP §6.13), Admin only. Nothing is copied: the
 * workspace only remembers when it was asked, and the deck then adds the
 * sample cards (with their real recordings) for the people who review.
 * Loading again gives a fresh set; turning it off removes them for everyone.
 */
export async function setDemo(db: Db, scope: Scope, on: boolean, now = new Date()): Promise<number | null> {
  requirePermission(scope, "workspace.configure");
  await db.update(orgs).set({ demoAt: on ? now : null }).where(eq(orgs.id, scope.orgId));
  await recordAudit(db, { orgId: scope.orgId, actorId: scope.userId, action: on ? "demo.loaded" : "demo.removed" });
  return on ? now.getTime() : null;
}
