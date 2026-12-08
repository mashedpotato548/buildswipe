import { and, eq, inArray, isNull } from "drizzle-orm";
import { githubRepoGrants, repos, webhookDeliveries } from "../db/schema";
import type { Db } from "../db/types";
import type { GitHub } from "../github/client";
import { checksNews, pullRequestNews } from "./cards";
import { settleFromWebhook } from "./claude-links";
import { afterBuildRun, type RequestDeps } from "./requests";
import { settleJobFromWebhook } from "./workflow-jobs";

/**
 * What we do when GitHub tells us something. Payloads are data from outside:
 * every field is checked before use, nothing in them is ever interpreted as
 * an instruction, and a delivery received twice changes nothing (§6.8).
 */

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const child = (value: unknown, key: string): Json => (isObject(value) && isObject(value[key]) ? (value[key] as Json) : {});

/** "BuildSwipe <mode> <ref>": the run title our workflow sets. */
const RUN_TITLE = /^BuildSwipe ([a-z-]+) ([A-Za-z0-9_-]{10,64})$/;

export type DeliveryResult = "handled" | "ignored" | "duplicate";

export async function handleDelivery(
  db: Db,
  github: GitHub,
  delivery: { id: string; event: string; payload: unknown },
  now = new Date(),
  /** What a request needs to move on when its build ends. Without it, the request's own screen catches up. */
  requestDeps: RequestDeps | null = null,
): Promise<DeliveryResult> {
  const [seen] = await db
    .select({ id: webhookDeliveries.deliveryId })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.deliveryId, delivery.id))
    .limit(1);
  if (seen) return "duplicate";

  const handled = await apply(db, github, delivery.event, delivery.payload, now, requestDeps);
  // Recorded only after success: if we failed, GitHub's redelivery must be processed.
  await db
    .insert(webhookDeliveries)
    .values({ deliveryId: delivery.id, event: delivery.event.slice(0, 64), receivedAt: now })
    .onConflictDoNothing();
  return handled ? "handled" : "ignored";
}

async function apply(db: Db, github: GitHub, event: string, payload: unknown, now: Date, requestDeps: RequestDeps | null): Promise<boolean> {
  if (!isObject(payload)) return false;
  const action = str(payload.action);

  if (event === "installation") {
    const installationId = num(child(payload, "installation").id);
    if (installationId === null) return false;
    if (action === "deleted") {
      // Our App was uninstalled: its repositories are no longer connected.
      await db
        .update(repos)
        .set({ removedAt: now })
        .where(and(eq(repos.installationId, installationId), isNull(repos.removedAt)));
      // And none of them can still be picked from a list made a few minutes ago.
      await db.delete(githubRepoGrants).where(eq(githubRepoGrants.installationId, installationId));
      return true;
    }
    if (action === "suspend" || action === "unsuspend" || action === "new_permissions_accepted") {
      await db.update(repos).set({ factsAt: null }).where(eq(repos.installationId, installationId));
      return true;
    }
    return false;
  }

  if (event === "installation_repositories" && action === "removed") {
    const removed = Array.isArray(payload.repositories_removed) ? payload.repositories_removed : [];
    const ids = removed.map((repository) => (isObject(repository) ? num(repository.id) : null)).filter((id) => id !== null);
    if (ids.length === 0) return false;
    await db
      .update(repos)
      .set({ removedAt: now })
      .where(and(inArray(repos.githubRepoId, ids.slice(0, 500)), isNull(repos.removedAt)));
    await db.delete(githubRepoGrants).where(inArray(githubRepoGrants.githubRepoId, ids.slice(0, 500)));
    return true;
  }

  if (event === "workflow_run" && action === "completed") {
    const run = child(payload, "workflow_run");
    const runId = num(run.id);
    const githubRepoId = num(child(payload, "repository").id);
    const title = RUN_TITLE.exec(str(run.display_title) ?? "");
    if (runId === null || githubRepoId === null) return false;
    // Any other mode is a job whose result we are waiting for (the configuration agent).
    if (title?.[1] && title[2] && title[1] !== "test") {
      const job = await settleJobFromWebhook(db, github, { githubRepoId, runId, ref: title[2] }, now);
      if (job && requestDeps) await afterBuildRun(db, requestDeps, job, now);
      return job !== null;
    }
    return settleFromWebhook(db, github, { githubRepoId, runId, checkRef: title?.[2] ?? null }, now);
  }

  if (event === "pull_request" && action === "closed") {
    const pull = child(payload, "pull_request");
    const number = num(pull.number) ?? num(payload.number);
    const githubRepoId = num(child(payload, "repository").id);
    if (number === null || githubRepoId === null) return false;
    // Our setup pull request was merged or closed: re-read the repository at the next look.
    const changed = await db
      .update(repos)
      .set({ factsAt: null })
      .where(and(eq(repos.githubRepoId, githubRepoId), eq(repos.setupPrNumber, number), isNull(repos.removedAt)))
      .returning({ id: repos.id });
    if (changed.length > 0) return true;
    // The pull request of a request was merged or closed by a person on GitHub itself.
    if (!requestDeps) return false;
    return pullRequestNews(db, requestDeps, { githubRepoId, number, fate: pull.merged === true ? "merged" : "closed" }, now);
  }

  // The pull request of a request changed on GitHub (new commits, draft or not): its card is read again.
  if (event === "pull_request" && (action === "synchronize" || action === "ready_for_review" || action === "converted_to_draft" || action === "edited")) {
    const number = num(child(payload, "pull_request").number) ?? num(payload.number);
    const githubRepoId = num(child(payload, "repository").id);
    if (number === null || githubRepoId === null || !requestDeps) return false;
    return pullRequestNews(db, requestDeps, { githubRepoId, number, fate: "changed" }, now);
  }

  // The checks of a commit moved: the cards on that commit are read again at the next look.
  if ((event === "check_suite" && action === "completed") || event === "status") {
    const sha = event === "status" ? str(payload.sha) : str(child(payload, "check_suite").head_sha);
    const githubRepoId = num(child(payload, "repository").id);
    if (!sha || !/^[0-9a-f]{40,64}$/.test(sha) || githubRepoId === null) return false;
    return checksNews(db, { githubRepoId, sha });
  }

  return false;
}
