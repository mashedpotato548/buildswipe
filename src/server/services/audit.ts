import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { AuditEntry } from "@/features/audit/format";
import { auditEvents, users } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { requirePermission, type Scope } from "../tenant";

export type AuditAction =
  | "workspace.created"
  | "member.invited"
  | "invitation.revoked"
  | "member.joined"
  | "member.roleChanged"
  | "member.removed"
  | "repo.connected"
  | "repo.disconnected"
  | "repo.setupProposed"
  | "repo.settingsChanged"
  | "demo.loaded"
  | "demo.removed"
  | "claude.secretNamed"
  | "claude.tested"
  | "preview.analyzed"
  | "preview.configSaved"
  | "preview.valueSet"
  | "preview.valueRemoved"
  | "preview.started"
  | "preview.stopped"
  | "request.created"
  | "request.confirmed"
  | "request.changeAsked"
  | "request.retried"
  | "request.sent"
  | "request.pullOpened"
  | "request.qaStarted"
  | "request.qaFinished"
  | "request.fixAsked"
  | "request.attachmentAdded"
  | "request.attachmentRemoved"
  | "request.merged"
  | "request.rejected"
  | "request.changesRequested"
  | "request.mergedOnGithub"
  | "request.closedOnGithub";

/** Appends one line to the workspace's audit log. Rows are never updated or deleted by the app. */
export async function recordAudit(
  db: DbOrTx,
  entry: {
    orgId: string;
    actorId: string | null;
    action: AuditAction;
    detail?: Record<string, string | number | boolean | null>;
  },
): Promise<void> {
  await db.insert(auditEvents).values({
    orgId: entry.orgId,
    actorId: entry.actorId,
    action: entry.action,
    detail: entry.detail ?? null,
  });
}

export const AUDIT_PAGE = 50;
/** The export is one file: the latest lines up to this many. */
export const AUDIT_EXPORT_MAX = 20_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A cursor is "<ISO time>_<id>" of the last line shown. Anything else is refused. */
function readCursor(cursor: string): { at: string; id: string } {
  const cut = cursor.lastIndexOf("_");
  const at = cut > 0 ? new Date(cursor.slice(0, cut)) : new Date(Number.NaN);
  const id = cursor.slice(cut + 1);
  if (Number.isNaN(at.getTime()) || !UUID.test(id)) throw new AppError("invalid");
  return { at: at.toISOString(), id };
}

// Times are compared to the millisecond, the precision a cursor carries.
const at = sql<Date>`date_trunc('milliseconds', ${auditEvents.createdAt})`;

async function readAudit(db: DbOrTx, scope: Scope, options: { before?: string | null; limit: number }): Promise<AuditEntry[]> {
  const cursor = options.before ? readCursor(options.before) : null;
  const rows = await db
    .select({ id: auditEvents.id, at: auditEvents.createdAt, action: auditEvents.action, detail: auditEvents.detail, actor: users.name, email: users.email })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.actorId))
    .where(and(eq(auditEvents.orgId, scope.orgId), cursor ? sql`(${at}, ${auditEvents.id}) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)` : undefined))
    .orderBy(desc(at), desc(auditEvents.id))
    .limit(options.limit);

  // A line about a member stores the member's id: shown as a name.
  const memberIds = [...new Set(rows.map((row) => row.detail?.member).filter((id): id is string => typeof id === "string" && UUID.test(id)))];
  const names = new Map<string, string>();
  if (memberIds.length > 0) {
    const people = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, memberIds));
    for (const person of people) names.set(person.id, person.name ?? person.email);
  }
  return rows.map((row) => {
    const member = typeof row.detail?.member === "string" ? names.get(row.detail.member) : undefined;
    return {
      id: row.id,
      at: row.at.toISOString(),
      actor: row.actor,
      email: row.email,
      action: row.action,
      detail: row.detail ? { ...row.detail, ...(member ? { memberName: member } : {}) } : null,
    };
  });
}

/** One page of this workspace's log, newest first. `next` is the cursor of the following page, or `null` at the end. */
export async function listAudit(db: DbOrTx, scope: Scope, before: string | null = null, limit = AUDIT_PAGE): Promise<{ entries: AuditEntry[]; next: string | null }> {
  requirePermission(scope, "audit.view");
  const rows = await readAudit(db, scope, { before, limit: limit + 1 });
  const entries = rows.slice(0, limit);
  const last = entries[entries.length - 1];
  return { entries, next: rows.length > limit && last ? `${last.at}_${last.id}` : null };
}

/** Everything the export holds, newest first. */
export async function exportAudit(db: DbOrTx, scope: Scope): Promise<AuditEntry[]> {
  requirePermission(scope, "audit.view");
  return readAudit(db, scope, { limit: AUDIT_EXPORT_MAX });
}
