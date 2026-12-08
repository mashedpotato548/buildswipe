import { auditEvents } from "../db/schema";
import type { DbOrTx } from "../db/types";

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
