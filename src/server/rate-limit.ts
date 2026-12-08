import { sql } from "drizzle-orm";
import { rateLimits } from "./db/schema";
import type { DbOrTx } from "./db/types";
import { AppError } from "./errors";

export type RateRule = { limit: number; windowSeconds: number };

/** Fixed-window limits. Later steps add request creation. */
export const RATE_RULES = {
  createWorkspace: { limit: 5, windowSeconds: 86_400 },
  invite: { limit: 30, windowSeconds: 3_600 },
  testNotification: { limit: 5, windowSeconds: 60 },
  subscribePush: { limit: 20, windowSeconds: 3_600 },
  githubConnect: { limit: 20, windowSeconds: 3_600 },
  proposeSetup: { limit: 10, windowSeconds: 3_600 },
  claudeTest: { limit: 6, windowSeconds: 3_600 },
  /** Per workspace: each start costs sandbox time. */
  sandboxStart: { limit: 20, windowSeconds: 3_600 },
  /** Per workspace: each analysis is a run of the AI agent. */
  previewAnalyze: { limit: 10, windowSeconds: 3_600 },
  previewEnter: { limit: 120, windowSeconds: 3_600 },
  /** Requests a person may create, and AI calls made for them (each sheet written or rewritten). */
  requestCreate: { limit: 20, windowSeconds: 3_600 },
  aiCall: { limit: 40, windowSeconds: 3_600 },
  /** Agent runs a workspace may start: first builds, changes and retries together. */
  requestBuild: { limit: 30, windowSeconds: 3_600 },
  /** Filmed QA runs a workspace may start. */
  qaStart: { limit: 40, windowSeconds: 3_600 },
  /** "What changes" summaries our AI writes for a workspace's cards (one per commit sent to the Validators). */
  cardSummary: { limit: 60, windowSeconds: 3_600 },
  /** Images a person may attach to requests. */
  attachmentAdd: { limit: 40, windowSeconds: 3_600 },
} as const satisfies Record<string, RateRule>;

export function windowStart(now: Date, windowSeconds: number): Date {
  const ms = windowSeconds * 1000;
  return new Date(Math.floor(now.getTime() / ms) * ms);
}

/**
 * Counts one more use of `key` in the current fixed window and refuses once
 * the limit is passed. The count lives in the database because a serverless
 * function keeps no memory between requests.
 */
export async function consumeRate(db: DbOrTx, key: string, rule: RateRule, now = new Date()): Promise<void> {
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart: windowStart(now, rule.windowSeconds), count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  if (!row || row.count > rule.limit) throw new AppError("rateLimited");
}
