import { and, eq, inArray } from "drizzle-orm";
import { can, ROLES, type Role } from "@/features/access/roles";
import { ALWAYS_PROTECTED, DEFAULT_PROTECTED } from "@/features/requests/protected";
import { cleanText } from "@/features/requests/spec";
import {
  detectSensitive,
  diffLimitOf,
  MAX_DIFF_LINES,
  MAX_REPO_VALIDATORS,
  mergeMethodOf,
  MIN_DIFF_LINES,
  QA_NOTES_MAX,
  readPatterns,
  type MergeMethod,
} from "@/features/repos/settings";
import { memberships, repos, requests, users } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import type { GitHub } from "../github/client";
import { requirePermission, type Scope } from "../tenant";
import { recordAudit } from "./audit";
import { getRepo, type Repo } from "./repos";

export type Reviewer = { id: string; name: string | null; email: string; role: Role };

export type RepoSettingsView = {
  id: string;
  fullName: string;
  /** The patterns in force, one per line on the screen. */
  protectedPaths: string[];
  /** Protected whatever the list says: shown, never editable. */
  alwaysProtected: string[];
  /** Folders of the repository that look sensitive and that the list does not cover yet. */
  detected: string[];
  maxDiffLines: number;
  mergeMethod: MergeMethod;
  qaEnabled: boolean;
  qaNotes: string;
  /** `null`: everyone who reviews. Otherwise the ids of `reviewers` who may decide on this repository. */
  validatorIds: string[] | null;
  reviewers: Reviewer[];
};

/** The members whose role lets them decide on a card (Validators and Admins). */
async function listReviewers(db: DbOrTx, scope: Scope): Promise<Reviewer[]> {
  const roles = ROLES.filter((role) => can(role, "deck.decide"));
  return db
    .select({ id: users.id, name: users.name, email: users.email, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.orgId, scope.orgId), inArray(memberships.role, roles)))
    .orderBy(memberships.createdAt);
}

/** Folder names read on GitHub, to suggest paths to protect. GitHub out of reach: no suggestion, never an error. */
async function detectedFor(github: GitHub | null, repo: Repo, current: readonly string[]): Promise<string[]> {
  if (!github) return [];
  try {
    const token = await github.installationToken(repo.installationId, repo.githubRepoId, { contents: "read" });
    if (!token) return [];
    const branch = await github.getBranch(token, repo, repo.defaultBranch);
    const folders = branch ? await github.listFolders(token, repo, branch.sha) : null;
    return folders ? detectSensitive(folders, current) : [];
  } catch {
    return [];
  }
}

export async function repoSettings(db: Db, github: GitHub | null, scope: Scope, repoId: string): Promise<RepoSettingsView> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  const reviewers = await listReviewers(db, scope);
  const protectedPaths = repo.protectedPaths ?? [...DEFAULT_PROTECTED];
  const known = new Set(reviewers.map((reviewer) => reviewer.id));
  return {
    id: repo.id,
    fullName: `${repo.owner}/${repo.name}`,
    protectedPaths,
    alwaysProtected: [...ALWAYS_PROTECTED],
    detected: await detectedFor(github, repo, [...ALWAYS_PROTECTED, ...protectedPaths]),
    maxDiffLines: diffLimitOf(repo.maxDiffLines),
    mergeMethod: mergeMethodOf(repo.mergeMethod),
    qaEnabled: repo.qaEnabled,
    qaNotes: repo.qaNotes ?? "",
    // Someone who left or lost the role no longer counts, and is not shown.
    validatorIds: repo.validatorIds ? repo.validatorIds.filter((id) => known.has(id)) : null,
    reviewers,
  };
}

export type RepoSettingsInput = {
  protectedPaths: string[];
  maxDiffLines: number;
  mergeMethod: MergeMethod;
  qaEnabled: boolean;
  qaNotes: string;
  validatorIds: string[] | null;
};

/**
 * Saves the settings of a repository. Admin only, checked here. The list of
 * Validators can only name people of THIS workspace whose role already lets
 * them decide: it narrows who decides, it never gives the right.
 */
export async function updateRepoSettings(db: Db, scope: Scope, repoId: string, input: RepoSettingsInput): Promise<void> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);

  const patterns = readPatterns(input.protectedPaths);
  if (!patterns.ok) throw new AppError("invalid");
  if (!Number.isInteger(input.maxDiffLines) || input.maxDiffLines < MIN_DIFF_LINES || input.maxDiffLines > MAX_DIFF_LINES) throw new AppError("invalid");
  const qaNotes = cleanText(input.qaNotes, QA_NOTES_MAX);

  let validatorIds: string[] | null = null;
  if (input.validatorIds !== null) {
    const wanted = [...new Set(input.validatorIds)];
    const allowed = new Set((await listReviewers(db, scope)).map((reviewer) => reviewer.id));
    // An empty list would leave cards nobody can decide on.
    if (wanted.length === 0 || wanted.length > MAX_REPO_VALIDATORS || wanted.some((id) => !allowed.has(id))) throw new AppError("invalid");
    validatorIds = wanted;
  }

  const next = {
    protectedPaths: patterns.patterns,
    maxDiffLines: input.maxDiffLines,
    mergeMethod: mergeMethodOf(input.mergeMethod),
    qaEnabled: input.qaEnabled,
    qaNotes: qaNotes.length > 0 ? qaNotes : null,
    validatorIds,
  };
  const before = {
    protectedPaths: repo.protectedPaths ?? [...DEFAULT_PROTECTED],
    maxDiffLines: diffLimitOf(repo.maxDiffLines),
    mergeMethod: mergeMethodOf(repo.mergeMethod),
    qaEnabled: repo.qaEnabled,
    qaNotes: repo.qaNotes,
    validatorIds: repo.validatorIds,
  };
  const changed = (Object.keys(next) as (keyof typeof next)[]).filter((key) => JSON.stringify(next[key]) !== JSON.stringify(before[key]));
  if (changed.length === 0) return;

  await db.transaction(async (tx) => {
    await tx.update(repos).set(next).where(and(eq(repos.id, repo.id), eq(repos.orgId, scope.orgId)));
    // Cards of this repository are read again: their risk depends on the protected paths.
    await tx.update(requests).set({ cardAt: null }).where(and(eq(requests.repoId, repo.id), eq(requests.orgId, scope.orgId), eq(requests.status, "awaiting_validator")));
    // The log says which settings changed, never their content (notes are free text).
    await recordAudit(tx, { orgId: scope.orgId, actorId: scope.userId, action: "repo.settingsChanged", detail: { repo: `${repo.owner}/${repo.name}`, changed: changed.join(", ") } });
  });
}
