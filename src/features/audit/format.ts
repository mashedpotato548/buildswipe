import { isRole } from "@/features/access/roles";
import { m } from "@/i18n";

/**
 * The audit log as people read it (PROMPT_MVP §6.12). Pure: turns a stored
 * line (an action and a few ids and numbers) into words, and into a CSV file.
 * A line holds no free text from a request or a repository.
 */

export type AuditDetail = Record<string, string | number | boolean | null>;

export type AuditEntry = {
  id: string;
  /** ISO timestamp. */
  at: string;
  /** `null`: nobody. BuildSwipe did it on its own, or GitHub told us. */
  actor: string | null;
  email: string | null;
  action: string;
  detail: AuditDetail | null;
};

const t = m.audit;

export function auditAction(action: string): string {
  return (t.actions as Record<string, string>)[action] ?? action;
}

export function auditActor(entry: Pick<AuditEntry, "actor" | "email" | "action">): string {
  if (entry.actor ?? entry.email) return entry.actor ?? entry.email ?? "";
  return entry.action.endsWith("OnGithub") ? t.github : t.system;
}

const text = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value : null);
const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** `Request #12`, or nothing when the line is not about a request. */
export function auditRequest(detail: AuditDetail | null): string | null {
  const number = count(detail?.request);
  return number === null ? null : t.request(number);
}

/** What else the line says, in a fixed order, from known keys only. */
export function auditNotes(detail: AuditDetail | null): string[] {
  if (!detail) return [];
  const notes: string[] = [];
  const add = (note: string | null) => {
    if (note) notes.push(note);
  };
  add(text(detail.repo));
  add(text(detail.name));
  const pull = count(detail.pull);
  add(pull === null ? null : t.pull(pull));
  const round = count(detail.round);
  add(round !== null && round > 0 ? t.round(round + 1) : null);
  const method = text(detail.method);
  add(method ? t.method(method) : null);
  const reason = text(detail.reason);
  add(reason ? ((m.reject.reasons as Record<string, string>)[reason] ?? null) : null);
  const role = (key: string) => {
    const value = detail[key];
    return isRole(value) ? m.roles[value] : null;
  };
  add(text(detail.memberName));
  add(text(detail.email));
  const from = role("from");
  const to = role("to");
  add(from && to ? t.roleChange(from, to) : role("role"));
  add(text(detail.secret));
  const passed = count(detail.passed);
  if (passed !== null) add(t.qa(passed, count(detail.failed) ?? 0, count(detail.blocked) ?? 0));
  if (detail.ran === false) add(t.qaNotRun);
  add(text(detail.changed) ? t.changed(String(detail.changed)) : null);
  return notes;
}

/**
 * One CSV cell. Always quoted; a value a spreadsheet would run as a formula
 * (it starts with = + - @ or a tab) gets a leading apostrophe.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const CSV_COLUMNS = ["when_utc", "who", "email", "action", "request", "details"] as const;

/** The whole file: a header, one line per entry, CRLF as spreadsheets expect, a BOM so accents survive. */
export function auditCsv(entries: readonly AuditEntry[]): string {
  const lines = [CSV_COLUMNS.map(csvCell).join(",")];
  for (const entry of entries) {
    const request = count(entry.detail?.request);
    lines.push(
      [entry.at, auditActor(entry), entry.email ?? "", auditAction(entry.action), request === null ? "" : `#${request}`, auditNotes(entry.detail).join("; ")]
        .map(csvCell)
        .join(","),
    );
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}
