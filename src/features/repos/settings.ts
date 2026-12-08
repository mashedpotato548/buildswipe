import { DEFAULT_PROTECTED, isPattern, MAX_PATTERNS, protectedHits } from "@/features/requests/protected";

/**
 * The settings of one repository (PROMPT_MVP §6.10). Pure: the rules that
 * decide what a setting may be, shared by the screen (which only helps) and
 * the server (which decides).
 */

export const MERGE_METHODS = ["squash", "merge", "rebase"] as const;
export type MergeMethod = (typeof MERGE_METHODS)[number];

export function mergeMethodOf(value: unknown): MergeMethod {
  return value === "merge" || value === "rebase" ? value : "squash";
}

/** The largest change one request may publish, in changed lines (added + removed). */
export const DEFAULT_MAX_DIFF_LINES = 2_000;
export const MIN_DIFF_LINES = 50;
export const MAX_DIFF_LINES = 20_000;

export function diffLimitOf(value: number | null | undefined): number {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_DIFF_LINES && value <= MAX_DIFF_LINES ? value : DEFAULT_MAX_DIFF_LINES;
}

export const QA_NOTES_MAX = 1_000;
export const MAX_REPO_VALIDATORS = 50;

/**
 * Who may decide on this repository's cards. `null` (no list) means everyone
 * who reviews in the workspace; a list narrows it, and never widens it: the
 * role is still checked first.
 */
export function mayDecideOn(validatorIds: readonly string[] | null | undefined, userId: string): boolean {
  return !Array.isArray(validatorIds) || validatorIds.includes(userId);
}

export type PatternsResult = { ok: true; patterns: string[] } | { ok: false; bad: string };

/** One pattern per line, as typed: trimmed, without blanks or repeats. The first unreadable one refuses the lot. */
export function readPatterns(lines: readonly string[]): PatternsResult {
  const patterns: string[] = [];
  for (const line of lines) {
    const pattern = line.trim();
    if (pattern.length === 0 || patterns.includes(pattern)) continue;
    // The check is a type guard written for unknown input: asked that way, it leaves `pattern` a string either way.
    const readable: unknown = pattern;
    if (!isPattern(readable)) return { ok: false, bad: pattern.slice(0, 80) };
    patterns.push(pattern);
  }
  if (patterns.length > MAX_PATTERNS) return { ok: false, bad: patterns[MAX_PATTERNS] ?? "" };
  return { ok: true, patterns };
}

/** Folder names that usually hold sign-in, payment or database-change code, beyond the ones our defaults already cover. */
const SENSITIVE_FOLDERS = new Set([
  "auth",
  "authentication",
  "login",
  "oauth",
  "sso",
  "payment",
  "payments",
  "billing",
  "checkout",
  "stripe",
  "paypal",
  "subscriptions",
  "migrations",
  "migration",
  "migrate",
  "alembic",
]);
const SKIPPED_FOLDERS = new Set(["node_modules", "vendor", "dist", "build", ".git", ".next", "__pycache__"]);
export const MAX_DETECTED = 12;

/**
 * "Detected" folders (PROMPT_MVP §6.10): among the folders of the repository,
 * those whose name says sign-in, payment or migration and that the current
 * patterns do not protect yet, as patterns the Admin can add with one tap.
 * Names only: no file is opened.
 */
export function detectSensitive(folders: readonly string[], current: readonly string[] = DEFAULT_PROTECTED): string[] {
  const found: string[] = [];
  const sorted = [...new Set(folders)].filter((folder) => isPattern(`${folder}/**`)).sort((a, b) => a.length - b.length || a.localeCompare(b));
  for (const folder of sorted) {
    const parts = folder.split("/");
    if (parts.some((part) => SKIPPED_FOLDERS.has(part.toLowerCase()))) continue;
    if (!SENSITIVE_FOLDERS.has((parts[parts.length - 1] ?? "").toLowerCase())) continue;
    // Already protected, by a pattern of the list or by a folder found above it.
    const probe = `${folder}/file`;
    if (protectedHits([probe], [...current, ...found]).length > 0) continue;
    found.push(`${folder}/**`);
    if (found.length >= MAX_DETECTED) break;
  }
  return found;
}
