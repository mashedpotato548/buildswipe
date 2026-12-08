import { and, eq, notInArray } from "drizzle-orm";
import { missingValues, parsePreviewConfig, type PreviewConfig } from "@/features/preview/config";
import { seal, unseal } from "../crypto";
import { previewConfigs, previewValues } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { requirePermission, type Scope } from "../tenant";
import { recordAudit } from "./audit";
import { getRepo, type Repo } from "./repos";

/**
 * The preview configuration of a repository and the CTO's test values
 * (PROMPT_MVP §6.3). Values are encrypted at rest, tied to their repository
 * and their name, and never sent back to a browser: the interface only
 * learns which names have one.
 */
export type PreviewConfigRow = typeof previewConfigs.$inferSelect;

export type PreviewSetup = {
  config: PreviewConfig | null;
  source: "agent" | "manual" | null;
  /** Names that have a stored test value. Never the values. */
  valuesSet: string[];
  missing: string[];
  tested: { at: string; healthy: boolean } | null;
};

const MAX_VALUE_LENGTH = 4_000;
const valueContext = (repoId: string, name: string) => `${repoId}:${name}`;

export async function configRow(db: DbOrTx, repo: Repo): Promise<PreviewConfigRow | null> {
  const [row] = await db
    .select()
    .from(previewConfigs)
    .where(and(eq(previewConfigs.repoId, repo.id), eq(previewConfigs.orgId, repo.orgId)))
    .limit(1);
  return row ?? null;
}

/** What is stored is validated again when read: a shape from an older version is treated as absent. */
export function readStoredConfig(row: PreviewConfigRow | null): PreviewConfig | null {
  if (!row?.config) return null;
  const parsed = parsePreviewConfig(row.config);
  return parsed.ok ? parsed.config : null;
}

async function valueNames(db: DbOrTx, repo: Repo): Promise<string[]> {
  const rows = await db
    .select({ name: previewValues.name })
    .from(previewValues)
    .where(and(eq(previewValues.repoId, repo.id), eq(previewValues.orgId, repo.orgId)));
  return rows.map((row) => row.name).sort();
}

export async function previewSetupFor(db: DbOrTx, repo: Repo): Promise<PreviewSetup> {
  const row = await configRow(db, repo);
  const config = readStoredConfig(row);
  const valuesSet = await valueNames(db, repo);
  return {
    config,
    source: config ? (row?.source === "agent" ? "agent" : "manual") : null,
    valuesSet,
    missing: config ? missingValues(config, new Set(valuesSet)) : [],
    tested: row?.testedAt && row.healthy !== null ? { at: row.testedAt.toISOString(), healthy: row.healthy } : null,
  };
}

export async function getPreviewSetup(db: DbOrTx, scope: Scope, repoId: string): Promise<PreviewSetup> {
  requirePermission(scope, "workspace.configure");
  return previewSetupFor(db, await getRepo(db, scope, repoId));
}

/**
 * Stores a configuration (from the review form, or from the agent). Any
 * change makes the last test result void, and test values whose variable is
 * no longer "provided" are deleted: we keep no secret we have no use for.
 */
export async function storeConfig(
  db: DbOrTx,
  repo: Repo,
  config: PreviewConfig,
  by: { source: "agent" | "manual"; userId: string | null; jobId?: string },
  now = new Date(),
): Promise<void> {
  const values = {
    config: config as unknown as Record<string, unknown>,
    source: by.source,
    testedAt: null,
    healthy: null,
    updatedBy: by.userId,
    updatedAt: now,
    ...(by.jobId ? { jobId: by.jobId } : {}),
  };
  await db
    .insert(previewConfigs)
    .values({ repoId: repo.id, orgId: repo.orgId, ...values })
    .onConflictDoUpdate({ target: previewConfigs.repoId, set: values });
  const keep = config.env.filter((env) => env.source === "provided").map((env) => env.name);
  await db
    .delete(previewValues)
    .where(
      keep.length > 0
        ? and(eq(previewValues.repoId, repo.id), notInArray(previewValues.name, keep))
        : eq(previewValues.repoId, repo.id),
    );
}

export async function savePreviewConfig(db: Db, scope: Scope, repoId: string, input: unknown, now = new Date()): Promise<PreviewSetup> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  const parsed = parsePreviewConfig(input);
  if (!parsed.ok) throw new AppError("invalid");
  return db.transaction(async (tx) => {
    await storeConfig(tx, repo, parsed.config, { source: "manual", userId: scope.userId }, now);
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "preview.configSaved",
      detail: { repo: `${repo.owner}/${repo.name}` },
    });
    return previewSetupFor(tx, repo);
  });
}

/** Stores one TEST value, encrypted. The audit line holds the name, never the value. */
export async function setPreviewValue(
  db: Db,
  scope: Scope,
  repoId: string,
  input: { name: string; value: string },
  now = new Date(),
): Promise<PreviewSetup> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  const config = readStoredConfig(await configRow(db, repo));
  const wanted = config?.env.some((env) => env.name === input.name && env.source === "provided");
  if (!wanted) throw new AppError("invalid");
  if (input.value.length === 0 || input.value.length > MAX_VALUE_LENGTH || /[\u0000\r\n]/.test(input.value)) throw new AppError("invalid");
  return db.transaction(async (tx) => {
    const ciphertext = seal("preview-values", valueContext(repo.id, input.name), input.value);
    await tx
      .insert(previewValues)
      .values({ orgId: repo.orgId, repoId: repo.id, name: input.name, ciphertext, updatedBy: scope.userId, updatedAt: now })
      .onConflictDoUpdate({
        target: [previewValues.repoId, previewValues.name],
        set: { ciphertext, updatedBy: scope.userId, updatedAt: now },
      });
    await tx.update(previewConfigs).set({ testedAt: null, healthy: null }).where(eq(previewConfigs.repoId, repo.id));
    await recordAudit(tx, {
      orgId: scope.orgId,
      actorId: scope.userId,
      action: "preview.valueSet",
      detail: { repo: `${repo.owner}/${repo.name}`, name: input.name },
    });
    return previewSetupFor(tx, repo);
  });
}

export async function removePreviewValue(db: Db, scope: Scope, repoId: string, name: string): Promise<PreviewSetup> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  return db.transaction(async (tx) => {
    const removed = await tx
      .delete(previewValues)
      .where(and(eq(previewValues.repoId, repo.id), eq(previewValues.orgId, repo.orgId), eq(previewValues.name, name)))
      .returning({ id: previewValues.id });
    if (removed.length > 0) {
      await tx.update(previewConfigs).set({ testedAt: null, healthy: null }).where(eq(previewConfigs.repoId, repo.id));
      await recordAudit(tx, {
        orgId: scope.orgId,
        actorId: scope.userId,
        action: "preview.valueRemoved",
        detail: { repo: `${repo.owner}/${repo.name}`, name },
      });
    }
    return previewSetupFor(tx, repo);
  });
}

/**
 * The decrypted test values of ONE repository, for its own sandbox only.
 * A value that cannot be decrypted (moved from another row, other key) is
 * left out, so the preview stops on "missing value" instead of starting wrong.
 */
export async function decryptValues(db: DbOrTx, repo: Repo): Promise<Map<string, string>> {
  const rows = await db
    .select({ name: previewValues.name, ciphertext: previewValues.ciphertext })
    .from(previewValues)
    .where(and(eq(previewValues.repoId, repo.id), eq(previewValues.orgId, repo.orgId)));
  const values = new Map<string, string>();
  for (const row of rows) {
    const value = unseal("preview-values", valueContext(repo.id, row.name), row.ciphertext);
    if (value !== null) values.set(row.name, value);
  }
  return values;
}
