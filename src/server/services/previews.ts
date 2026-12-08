import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { can } from "@/features/access/roles";
import { missingValues, parsePreviewConfig, resolveEnv, type PreviewConfig } from "@/features/preview/config";
import { GATE_ENTER_PATH, GATE_SOURCE } from "@/features/preview/gate-source";
import {
  cleanLog,
  IDLE_MS,
  LOG_PHASES,
  parseReadOutput,
  PHASES,
  renderReadScript,
  RETENTION_MS,
  START_TIMEOUT_MS,
  stepsFor,
  type Phase,
  type PreviewStatus,
  type StepView,
} from "@/features/preview/phases";
import { renderCloneScript, renderEnvFile, renderRunScript, shellQuote } from "@/features/preview/run-script";
import { seal, unseal } from "../crypto";
import { previewConfigs, previewLogs, previews, repos, requests } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import { deriveFromGateKey, signGateEntry } from "../gate-token";
import type { GitHub } from "../github/client";
import { consumeRate, RATE_RULES } from "../rate-limit";
import { SandboxError, type SandboxProvider } from "../sandbox/types";
import { requirePermission, type Scope } from "../tenant";
import { recordAudit } from "./audit";
import { configRow, decryptValues, readStoredConfig } from "./preview-config";
import { getRepo, type Repo } from "./repos";

/**
 * A preview: one sandbox running one branch of one repository (PROMPT_MVP
 * §6.3 and §6.6). Nothing here waits: starting is a list of short steps, and
 * every look at the screen (the interface asks every 5 seconds) moves the
 * preview one step forward with `advance`. Two looks at the same moment
 * cannot run a step twice: each step is taken with a compare-and-set.
 */
export type Preview = typeof previews.$inferSelect;
export type PreviewDeps = { github: GitHub | null; sandbox: SandboxProvider };

/** How many sandboxes a workspace may have alive (starting or ready) at the same time. */
export const MAX_ACTIVE_SANDBOXES = 6;
/** A preview that has no sandbox this long after its start will never have one. */
const SANDBOX_CREATION_MS = 120_000;

export type PreviewView = {
  id: string;
  status: PreviewStatus;
  /** Which phase failed, or `timedOut`. */
  failure: string | null;
  ref: string;
  steps: StepView[];
  logs: { phase: Phase; text: string }[];
  startedAt: string;
  readyAt: string | null;
};

const ACTIVE = ["starting", "ready"] as const;
const gateContext = (previewId: string) => `preview:${previewId}`;

function snapshot(preview: Preview): PreviewConfig {
  const parsed = parsePreviewConfig(preview.config);
  if (!parsed.ok) throw new AppError("invalid");
  return parsed.config;
}

function gateKey(preview: Preview): string {
  const key = unseal("preview-gate", gateContext(preview.id), preview.gateKey);
  if (!key) throw new AppError("notFound");
  return key;
}

function skippedPhases(config: PreviewConfig): Set<Phase> {
  const skipped = new Set<Phase>();
  if (!config.install) skipped.add("install");
  if (config.setup.length === 0) skipped.add("setup");
  if (!config.build) skipped.add("build");
  return skipped;
}

async function reload(db: DbOrTx, preview: Preview): Promise<Preview> {
  const [fresh] = await db.select().from(previews).where(eq(previews.id, preview.id)).limit(1);
  return fresh ?? preview;
}

async function saveLog(db: DbOrTx, previewId: string, phase: Phase, text: string, secrets: readonly string[], now: Date): Promise<void> {
  const cleaned = cleanLog(text, secrets);
  await db
    .insert(previewLogs)
    .values({ previewId, phase, text: cleaned, updatedAt: now })
    .onConflictDoUpdate({ target: [previewLogs.previewId, previewLogs.phase], set: { text: cleaned, updatedAt: now } });
}

async function killQuietly(sandbox: SandboxProvider, sandboxId: string | null): Promise<void> {
  if (!sandboxId) return;
  try {
    await sandbox.kill(sandboxId);
  } catch (error) {
    // The provider deletes a forgotten sandbox itself after its retention time.
    console.error("[preview] sandbox not stopped:", error instanceof Error ? error.message : "unknown");
  }
}

/** Marks the preview failed at `phase`, records the outcome on the configuration, frees the sandbox. */
async function fail(
  db: DbOrTx,
  deps: PreviewDeps,
  preview: Preview,
  phase: Phase,
  failure: string,
  now: Date,
  note?: string,
): Promise<Preview> {
  const [failed] = await db
    .update(previews)
    .set({ status: "failed", phase, failure, stoppedAt: now })
    .where(and(eq(previews.id, preview.id), eq(previews.status, "starting")))
    .returning();
  if (!failed) return reload(db, preview);
  if (note) await saveLog(db, preview.id, phase, note, [], now);
  if (preview.kind === "test") await recordTest(db, failed, false, now);
  await killQuietly(deps.sandbox, failed.sandboxId);
  return failed;
}

/** The result of a "Test preview" counts only for the configuration it was started with. */
async function recordTest(db: DbOrTx, preview: Preview, healthy: boolean, now: Date): Promise<void> {
  await db
    .update(previewConfigs)
    .set({ testedAt: now, healthy })
    .where(and(eq(previewConfigs.repoId, preview.repoId), lte(previewConfigs.updatedAt, preview.createdAt)));
}

/** Every secret that could show up in a log of this preview: the CTO's test values and what we generated. */
async function secretsOf(db: DbOrTx, repo: Repo, preview: Preview, config: PreviewConfig): Promise<{ provided: Map<string, string>; mask: string[] }> {
  const provided = await decryptValues(db, repo);
  const key = gateKey(preview);
  const generated = config.env
    .filter((env) => env.generator === "random_secret")
    .map((env) => deriveFromGateKey(key, `env:${env.name}`));
  return { provided, mask: [...provided.values(), ...generated, key] };
}

/** Step 1: make the sandbox and fetch the code. The GitHub token lives for this one command. */
async function beginSandbox(db: DbOrTx, deps: PreviewDeps, repo: Repo, preview: Preview, now: Date): Promise<Preview> {
  const [claimed] = await db
    .update(previews)
    .set({ phase: "code" })
    .where(and(eq(previews.id, preview.id), eq(previews.status, "starting"), eq(previews.phase, "sandbox")))
    .returning();
  if (!claimed) return reload(db, preview);

  let sandboxId: string;
  try {
    ({ sandboxId } = await deps.sandbox.create({
      previewId: preview.id,
      orgId: preview.orgId,
      timeoutMs: START_TIMEOUT_MS + 5 * 60_000,
      retentionMs: RETENTION_MS,
    }));
  } catch (error) {
    if (!(error instanceof SandboxError)) throw error;
    return fail(db, deps, claimed, "sandbox", "failed", now, "The sandbox could not be created.");
  }
  const [withSandbox] = await db.update(previews).set({ sandboxId }).where(eq(previews.id, preview.id)).returning();
  const current = withSandbox ?? claimed;

  // Read-only access to this one repository, asked for now and stored nowhere.
  const token = deps.github ? await deps.github.installationToken(repo.installationId, repo.githubRepoId, { contents: "read" }) : null;
  if (!token && deps.sandbox.name !== "local") {
    return fail(db, deps, current, "code", "failed", now, "GitHub did not give access to this repository.");
  }
  try {
    const layout = await deps.sandbox.layout(sandboxId, snapshot(current).port);
    const source = deps.sandbox.cloneSource(repo, token ?? "");
    const script = `${layout.stateDir}/clone.sh`;
    await deps.sandbox.writeFile(
      sandboxId,
      script,
      renderCloneScript({ cloneUrl: source.cloneUrl, ref: current.ref, stateDir: layout.stateDir, appDir: layout.appDir, appUser: layout.appUser }),
    );
    await deps.sandbox.spawn(sandboxId, `bash ${shellQuote(script)}`, { BS_GIT_AUTH: source.auth });
  } catch (error) {
    // This step was taken once and for all: if it breaks half-way, nothing would ever finish it.
    if (!(error instanceof SandboxError)) throw error;
    return fail(db, deps, current, "code", "failed", now, "The sandbox stopped answering.");
  }
  return current;
}

/** Step 2: the code is there. Write the environment, start the gate, start the application's script. */
async function launch(db: DbOrTx, deps: PreviewDeps, repo: Repo, preview: Preview, sandboxId: string, now: Date): Promise<Preview> {
  const [claimed] = await db
    .update(previews)
    .set({ phase: "services" })
    .where(and(eq(previews.id, preview.id), eq(previews.status, "starting"), eq(previews.phase, "code")))
    .returning();
  if (!claimed) return reload(db, preview);

  const config = snapshot(claimed);
  const key = gateKey(claimed);
  const layout = await deps.sandbox.layout(sandboxId, config.port);
  const { provided } = await secretsOf(db, repo, claimed, config);
  const env = resolveEnv(config, provided, {
    previewUrl: deps.sandbox.url(sandboxId, layout.gatePort),
    databaseUrl: layout.databaseUrl,
    redisUrl: layout.redisUrl,
    random: (name) => deriveFromGateKey(key, `env:${name}`),
  });
  if (!env.ok) {
    return fail(db, deps, claimed, "services", "failed", now, `A test value is missing: ${env.missing.join(", ")}.`);
  }

  try {
    const runScript = `${layout.stateDir}/run.sh`;
    await deps.sandbox.writeFile(sandboxId, `${layout.stateDir}/env`, renderEnvFile(env.env));
    await deps.sandbox.writeFile(sandboxId, runScript, renderRunScript(config, layout));
    await deps.sandbox.writeFile(sandboxId, layout.gateKeyFile, `${key}\n`);
    await deps.sandbox.writeFile(sandboxId, layout.gateFile, GATE_SOURCE);
    await deps.sandbox.spawn(sandboxId, `node ${shellQuote(layout.gateFile)}`, {
      BS_GATE_KEY_FILE: layout.gateKeyFile,
      BS_GATE_PORT: String(layout.gatePort),
      BS_APP_PORT: String(config.port),
      ...(layout.gateInsecure ? { BS_GATE_INSECURE: "1" } : {}),
    });
    await deps.sandbox.spawn(sandboxId, `bash ${shellQuote(runScript)}`);
  } catch (error) {
    if (!(error instanceof SandboxError)) throw error;
    return fail(db, deps, claimed, "services", "failed", now, "The sandbox stopped answering.");
  }
  return claimed;
}

/** Moves a starting preview one step forward. Safe to call as often as the screen is looked at. */
export async function advancePreview(db: DbOrTx, deps: PreviewDeps, repo: Repo, preview: Preview, now = new Date()): Promise<Preview> {
  if (preview.status !== "starting") return preview;
  const phase = PHASES.find((candidate) => candidate === preview.phase) ?? "sandbox";
  if (now.getTime() - preview.createdAt.getTime() > START_TIMEOUT_MS) return fail(db, deps, preview, phase, "timedOut", now);

  try {
    if (phase === "sandbox") return await beginSandbox(db, deps, repo, preview, now);
    if (!preview.sandboxId) {
      const late = now.getTime() - preview.createdAt.getTime() > SANDBOX_CREATION_MS;
      return late ? fail(db, deps, preview, "sandbox", "failed", now, "The sandbox could not be created.") : preview;
    }
    const sandboxId = preview.sandboxId;
    const config = snapshot(preview);
    const layout = await deps.sandbox.layout(sandboxId, config.port);
    const marker = randomBytes(16).toString("hex");
    const read = await deps.sandbox.exec(sandboxId, renderReadScript(layout.stateDir, marker));
    const { report, logs } = parseReadOutput(read.stdout, marker);

    const { mask } = await secretsOf(db, repo, preview, config);
    for (const logPhase of LOG_PHASES) {
      const text = logs[logPhase];
      if (text !== undefined && text.length > 0) await saveLog(db, preview.id, logPhase, text, mask, now);
    }
    if (!report) return preview;
    if (report.state === "failed") return fail(db, deps, preview, report.phase, "failed", now);

    if (phase === "code") return report.phase === "code" && report.state === "done" ? await launch(db, deps, repo, preview, sandboxId, now) : preview;

    if (report.phase === "health" && report.state === "done") {
      const [ready] = await db
        .update(previews)
        .set({ status: "ready", phase: "health", readyAt: now, lastSeenAt: now })
        .where(and(eq(previews.id, preview.id), eq(previews.status, "starting")))
        .returning();
      if (!ready) return reload(db, preview);
      if (ready.kind === "test") await recordTest(db, ready, true, now);
      // From now on the sandbox sleeps after 15 minutes without a visit (PROMPT_MVP §6.6).
      await deps.sandbox.keepAlive(sandboxId, IDLE_MS);
      return ready;
    }
    // Forward only: a late read never moves the screen back.
    if (PHASES.indexOf(report.phase) > PHASES.indexOf(phase)) {
      const [moved] = await db
        .update(previews)
        .set({ phase: report.phase })
        .where(and(eq(previews.id, preview.id), eq(previews.status, "starting"), eq(previews.phase, phase)))
        .returning();
      return moved ?? reload(db, preview);
    }
    return preview;
  } catch (error) {
    // The provider did not answer this time: the next look tries again, until the time limit.
    if (error instanceof SandboxError) return reload(db, preview);
    throw error;
  }
}

async function toView(db: DbOrTx, preview: Preview): Promise<PreviewView> {
  const config = snapshot(preview);
  const logs = await db.select().from(previewLogs).where(eq(previewLogs.previewId, preview.id));
  const phase = PHASES.find((candidate) => candidate === preview.phase) ?? "sandbox";
  return {
    id: preview.id,
    status: preview.status as PreviewStatus,
    failure: preview.failure,
    ref: preview.ref,
    steps: stepsFor(preview.status as PreviewStatus, phase, skippedPhases(config)),
    logs: PHASES.flatMap((candidate) => {
      const log = logs.find((row) => row.phase === candidate);
      return log ? [{ phase: candidate, text: log.text }] : [];
    }),
    startedAt: preview.createdAt.toISOString(),
    readyAt: preview.readyAt?.toISOString() ?? null,
  };
}

async function stop(db: DbOrTx, sandbox: SandboxProvider | null, preview: Preview, now: Date): Promise<void> {
  const [stopped] = await db
    .update(previews)
    .set({ status: "stopped", stoppedAt: now })
    .where(and(eq(previews.id, preview.id), inArray(previews.status, [...ACTIVE])))
    .returning();
  if (stopped && sandbox) await killQuietly(sandbox, stopped.sandboxId);
}

/** Ends every live preview of a repository (it was disconnected, or a new test replaces the old one). */
export async function stopRepoPreviews(db: DbOrTx, sandbox: SandboxProvider | null, repo: Repo, kind: string | null, now = new Date()): Promise<void> {
  const live = await db
    .select()
    .from(previews)
    .where(
      and(
        eq(previews.repoId, repo.id),
        eq(previews.orgId, repo.orgId),
        inArray(previews.status, [...ACTIVE]),
        kind ? eq(previews.kind, kind) : undefined,
      ),
    );
  for (const preview of live) await stop(db, sandbox, preview, now);
}

/**
 * "Test preview": starts the default branch in a fresh sandbox with the
 * reviewed configuration and the stored test values.
 */
export async function startTestPreview(db: Db, deps: PreviewDeps, scope: Scope, repoId: string, now = new Date()): Promise<PreviewView> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  const config = readStoredConfig(await configRow(db, repo));
  if (!config || !config.supported) throw new AppError("invalid");
  const provided = await decryptValues(db, repo);
  if (missingValues(config, new Set(provided.keys())).length > 0) throw new AppError("invalid");
  await consumeRate(db, `sandboxStart:${scope.orgId}`, RATE_RULES.sandboxStart, now);

  await stopRepoPreviews(db, deps.sandbox, repo, "test", now);

  const created = await createPreview(db, deps, repo, { kind: "test", requestId: null, ref: repo.defaultBranch, config, startedBy: scope.userId }, now);
  await recordAudit(db, {
    orgId: scope.orgId,
    actorId: scope.userId,
    action: "preview.started",
    detail: { repo: `${repo.owner}/${repo.name}`, kind: "test" },
  });
  return toView(db, await advancePreview(db, deps, repo, created, now));
}

/**
 * Takes a place under the workspace's ceiling and records the preview. A
 * request's preview may take the place of the ready preview that was visited
 * least recently: that sandbox was asleep, and its request can restart it.
 */
async function createPreview(
  db: Db,
  deps: PreviewDeps,
  repo: Repo,
  input: { kind: "test" | "request"; requestId: string | null; ref: string; config: PreviewConfig; startedBy: string | null },
  now: Date,
): Promise<Preview> {
  const id = crypto.randomUUID();
  let evicted: Preview | null = null;
  const created = await db.transaction(async (tx) => {
    // One workspace at a time through this check, so two starts cannot both take the last place.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`sandboxes:${repo.orgId}`}))`);
    const alive = await tx
      .select()
      .from(previews)
      .where(and(eq(previews.orgId, repo.orgId), inArray(previews.status, [...ACTIVE])));
    if (alive.length >= MAX_ACTIVE_SANDBOXES) {
      const idle = alive
        .filter((preview) => preview.status === "ready" && preview.kind === "request" && now.getTime() - (preview.lastSeenAt ?? preview.createdAt).getTime() > IDLE_MS)
        .sort((a, b) => (a.lastSeenAt ?? a.createdAt).getTime() - (b.lastSeenAt ?? b.createdAt).getTime())[0];
      if (input.kind !== "request" || !idle) throw new AppError("sandboxLimit");
      const [stopped] = await tx
        .update(previews)
        .set({ status: "stopped", failure: "replaced", stoppedAt: now })
        .where(and(eq(previews.id, idle.id), eq(previews.status, "ready")))
        .returning();
      if (!stopped) throw new AppError("sandboxLimit");
      evicted = stopped;
    }
    const [row] = await tx
      .insert(previews)
      .values({
        id,
        orgId: repo.orgId,
        repoId: repo.id,
        kind: input.kind,
        requestId: input.requestId,
        ref: input.ref,
        gateKey: seal("preview-gate", gateContext(id), randomBytes(32).toString("hex")),
        config: input.config as unknown as Record<string, unknown>,
        startedBy: input.startedBy,
        createdAt: now,
      })
      .returning();
    return row;
  });
  if (!created) throw new AppError("notFound");
  if (evicted) await killQuietly(deps.sandbox, (evicted as Preview).sandboxId);
  return created;
}

/** Whether this repository can run a preview right now: a reviewed configuration, supported, with every test value. */
export async function previewPossible(db: DbOrTx, repo: Repo): Promise<PreviewConfig | null> {
  const config = readStoredConfig(await configRow(db, repo));
  if (!config || !config.supported) return null;
  const provided = await decryptValues(db, repo);
  return missingValues(config, new Set(provided.keys())).length > 0 ? null : config;
}

/**
 * The preview of one request (PROMPT_MVP §6.6): the branch the agent just
 * pushed, with the repository's reviewed configuration. A new commit replaces
 * the previous preview of the same request.
 */
export async function startRequestPreview(
  db: Db,
  deps: PreviewDeps,
  repo: Repo,
  input: { requestId: string; branch: string; startedBy: string | null },
  now = new Date(),
): Promise<{ ok: true; preview: Preview } | { ok: false; reason: "noConfig" | "limit" }> {
  const config = await previewPossible(db, repo);
  if (!config) return { ok: false, reason: "noConfig" };
  await stopRequestPreviews(db, deps.sandbox, input.requestId, now);
  try {
    await consumeRate(db, `sandboxStart:${repo.orgId}`, RATE_RULES.sandboxStart, now);
    const created = await createPreview(db, deps, repo, { kind: "request", requestId: input.requestId, ref: input.branch, config, startedBy: input.startedBy }, now);
    return { ok: true, preview: await advancePreview(db, deps, repo, created, now) };
  } catch (error) {
    if (error instanceof AppError && (error.code === "sandboxLimit" || error.code === "rateLimited")) return { ok: false, reason: "limit" };
    throw error;
  }
}

/** The latest preview of a request, as stored. */
export async function requestPreview(db: DbOrTx, requestId: string): Promise<Preview | null> {
  const [latest] = await db
    .select()
    .from(previews)
    .where(eq(previews.requestId, requestId))
    .orderBy(desc(previews.createdAt), asc(previews.id))
    .limit(1);
  return latest ?? null;
}

/** Ends the previews of a request: a new commit arrived, or the request was merged or rejected. */
export async function stopRequestPreviews(db: DbOrTx, sandbox: SandboxProvider | null, requestId: string, now = new Date()): Promise<number> {
  const live = await db
    .select()
    .from(previews)
    .where(and(eq(previews.requestId, requestId), inArray(previews.status, [...ACTIVE])));
  for (const preview of live) await stop(db, sandbox, preview, now);
  return live.length;
}

/** A preview as the screens show it. `withLogs` is for the people who may read logs (PROMPT_MVP §6.6: the CTO). */
export async function previewView(db: DbOrTx, preview: Preview, withLogs: boolean): Promise<PreviewView> {
  const view = await toView(db, preview);
  return withLogs ? view : { ...view, logs: [] };
}

/** The latest test preview of a repository, moved one step forward if it is still starting. */
export async function getTestPreview(
  db: DbOrTx,
  deps: PreviewDeps | null,
  scope: Scope,
  repoId: string,
  now = new Date(),
): Promise<PreviewView | null> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  const [latest] = await db
    .select()
    .from(previews)
    .where(and(eq(previews.repoId, repo.id), eq(previews.orgId, scope.orgId), eq(previews.kind, "test")))
    .orderBy(desc(previews.createdAt), asc(previews.id))
    .limit(1);
  if (!latest) return null;
  let preview = latest;
  if (deps && preview.status === "starting") preview = await advancePreview(db, deps, repo, preview, now);
  // A preview nobody opened for a week is deleted (PROMPT_MVP §6.6).
  if (preview.status === "ready" && now.getTime() - (preview.lastSeenAt ?? preview.createdAt).getTime() > RETENTION_MS) {
    await stop(db, deps?.sandbox ?? null, preview, now);
    preview = await reload(db, preview);
  }
  return toView(db, preview);
}

async function ownPreview(db: DbOrTx, scope: Scope, previewId: string): Promise<{ preview: Preview; repo: Repo }> {
  const [row] = await db
    .select({ preview: previews, repo: repos })
    .from(previews)
    .innerJoin(repos, eq(repos.id, previews.repoId))
    .where(and(eq(previews.id, previewId), eq(previews.orgId, scope.orgId), eq(repos.orgId, scope.orgId)))
    .limit(1);
  if (!row) throw new AppError("notFound");
  return row;
}

export async function stopPreview(db: Db, deps: PreviewDeps, scope: Scope, previewId: string, now = new Date()): Promise<void> {
  requirePermission(scope, "workspace.configure");
  const { preview, repo } = await ownPreview(db, scope, previewId);
  await stop(db, deps.sandbox, preview, now);
  await recordAudit(db, {
    orgId: scope.orgId,
    actorId: scope.userId,
    action: "preview.stopped",
    detail: { repo: `${repo.owner}/${repo.name}`, kind: preview.kind },
  });
}

export type Entry = { state: "open"; url: string } | { state: "starting" } | { state: "gone" };

/**
 * A member asks to open a preview. After the membership check we wake the
 * sandbox if it slept and hand back a link that works once, for one minute.
 * The preview's address alone opens nothing.
 */
export async function enterPreview(db: Db, deps: PreviewDeps, scope: Scope, previewId: string, now = new Date()): Promise<Entry> {
  const { preview } = await ownPreview(db, scope, previewId);
  // Reviewers open any preview of their workspace; a Requester opens the previews of their own requests.
  if (!can(scope.role, "workspace.configure") && !can(scope.role, "deck.view")) {
    const [request] = preview.requestId
      ? await db
          .select({ requesterId: requests.requesterId })
          .from(requests)
          .where(and(eq(requests.id, preview.requestId), eq(requests.orgId, scope.orgId)))
          .limit(1)
      : [];
    if (!request || request.requesterId !== scope.userId) throw new AppError("forbidden");
  }
  if (preview.status === "starting") return { state: "starting" };
  if (preview.status !== "ready" || !preview.sandboxId) return { state: "gone" };
  await consumeRate(db, `previewEnter:${scope.userId}`, RATE_RULES.previewEnter, now);

  let state: Awaited<ReturnType<SandboxProvider["keepAlive"]>>;
  try {
    state = await deps.sandbox.keepAlive(preview.sandboxId, IDLE_MS);
  } catch (error) {
    if (!(error instanceof SandboxError)) throw error;
    return { state: "starting" };
  }
  if (state === "gone") {
    await db.update(previews).set({ status: "stopped", failure: "expired", stoppedAt: now }).where(eq(previews.id, preview.id));
    return { state: "gone" };
  }
  await db.update(previews).set({ lastSeenAt: now }).where(eq(previews.id, preview.id));
  const layout = await deps.sandbox.layout(preview.sandboxId, snapshot(preview).port);
  const token = signGateEntry(gateKey(preview), now.getTime());
  return { state: "open", url: `${deps.sandbox.url(preview.sandboxId, layout.gatePort)}${GATE_ENTER_PATH}?t=${token}` };
}

/**
 * The QA job of a request asks to open that request's preview (PROMPT_MVP
 * §6.7). The caller has already proved, with its run token, that it is that
 * job. The sandbox is kept awake for the whole test, and the link works once.
 */
export async function openPreviewForQa(db: Db, deps: PreviewDeps, preview: Preview, keepMs: number, now = new Date()): Promise<string | null> {
  if (preview.status !== "ready" || !preview.sandboxId) return null;
  let state: Awaited<ReturnType<SandboxProvider["keepAlive"]>>;
  try {
    state = await deps.sandbox.keepAlive(preview.sandboxId, keepMs);
  } catch (error) {
    if (!(error instanceof SandboxError)) throw error;
    return null;
  }
  if (state === "gone") {
    await db.update(previews).set({ status: "stopped", failure: "expired", stoppedAt: now }).where(eq(previews.id, preview.id));
    return null;
  }
  // Counts as visited until the tests end, so another request's preview does not take its place meanwhile.
  await db
    .update(previews)
    .set({ lastSeenAt: new Date(now.getTime() + Math.max(0, keepMs - IDLE_MS)) })
    .where(eq(previews.id, preview.id));
  const layout = await deps.sandbox.layout(preview.sandboxId, snapshot(preview).port);
  const token = signGateEntry(gateKey(preview), now.getTime(), 540);
  return `${deps.sandbox.url(preview.sandboxId, layout.gatePort)}${GATE_ENTER_PATH}?t=${token}`;
}

/** The masked logs of the latest test preview, as data for the configuration agent ("Ask the agent to fix"). */
export async function lastTestLogs(db: DbOrTx, repo: Repo): Promise<{ failedAt: string; logs: Record<string, string> } | null> {
  const [latest] = await db
    .select()
    .from(previews)
    .where(and(eq(previews.repoId, repo.id), eq(previews.orgId, repo.orgId), eq(previews.kind, "test")))
    .orderBy(desc(previews.createdAt))
    .limit(1);
  if (!latest || latest.status !== "failed") return null;
  const rows = await db.select().from(previewLogs).where(eq(previewLogs.previewId, latest.id));
  // The end of each log is what explains a failure; the whole stays well under the workflow's limits.
  return { failedAt: latest.phase, logs: Object.fromEntries(rows.map((row) => [row.phase, row.text.slice(-4_000)])) };
}
