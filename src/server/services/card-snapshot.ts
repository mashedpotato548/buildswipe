import { eq } from "drizzle-orm";
import { z } from "zod";
import { combineChecks } from "@/features/deck/checks";
import { fallbackSummary, SUMMARY_LIMITS } from "@/features/deck/summary";
import type { ChecksState } from "@/features/deck/types";
import { effectivePatterns, protectedHits } from "@/features/requests/protected";
import type { DiffSummarizer } from "../ai/diff-summarizer";
import { requests, type repos } from "../db/schema";
import type { DbOrTx } from "../db/types";
import type { GitHub } from "../github/client";
import { consumeRate, RATE_RULES } from "../rate-limit";

/**
 * What a card shows of a pull request, as last read on GitHub. Everything in
 * it was read with our own App's token: nothing here comes from what a
 * workflow run or an agent said about the code.
 */

type RequestRow = typeof requests.$inferSelect;
type Repo = typeof repos.$inferSelect;

const MAX_FILES_KEPT = 300;

const snapshotSchema = z.object({
  /** The head of the pull request on GitHub when it was read. */
  headSha: z.string().min(7).max(64),
  /** GitHub's global id of the pull request (its GraphQL API needs it). */
  nodeId: z.string().max(200),
  draft: z.boolean(),
  /** `null`: GitHub had not finished working out whether the branch merges cleanly. */
  mergeable: z.boolean().nullable(),
  additions: z.number().int().min(0),
  deletions: z.number().int().min(0),
  fileCount: z.number().int().min(0),
  /** GitHub listed only part of the files. */
  truncated: z.boolean(),
  files: z.array(z.object({ path: z.string().max(1_000), additions: z.number().int().min(0), deletions: z.number().int().min(0) })).max(MAX_FILES_KEPT),
  protectedHits: z.number().int().min(0),
  checks: z.enum(["passing", "failing", "pending", "none"]),
  /** "What changes": three short lines at most. */
  summary: z.array(z.string().max(SUMMARY_LIMITS.bullet + 10)).max(SUMMARY_LIMITS.bullets),
  summarySource: z.enum(["ai", "facts"]),
  /** The commit the summary was written from: it is not written twice for the same code. */
  summarySha: z.string().max(64),
});
export type CardSnapshot = z.infer<typeof snapshotSchema>;

export function readSnapshot(value: unknown): CardSnapshot | null {
  const parsed = snapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** What became of the pull request on GitHub. `unknown`: it could not be read this time. */
export type PullFate = "open" | "merged" | "closed" | "unknown";

/** A card whose checks still run is looked at again soon; a settled one, now and then. Webhooks void it at once. */
export function snapshotIsStale(row: Pick<RequestRow, "card" | "cardAt">, now: Date): boolean {
  const snapshot = readSnapshot(row.card);
  if (!snapshot || !row.cardAt) return true;
  const age = now.getTime() - row.cardAt.getTime();
  const moving: boolean = snapshot.checks === ("pending" satisfies ChecksState) || snapshot.mergeable === null;
  return age > (moving ? 20_000 : 120_000);
}

/**
 * Reads the pull request of a request on GitHub and stores what the card
 * needs. The "What changes" bullets are written by our AI from the diff, once
 * per commit; without the AI they are facts counted from the diff.
 */
export async function refreshCard(
  db: DbOrTx,
  deps: { github: GitHub | null; summarizer: DiffSummarizer | null },
  row: RequestRow,
  repo: Repo,
  title: string,
  now = new Date(),
): Promise<{ snapshot: CardSnapshot | null; fate: PullFate }> {
  const previous = readSnapshot(row.card);
  if (!deps.github || !row.pullNumber) return { snapshot: previous, fate: "unknown" };
  // Reading only: this token cannot change anything in the repository.
  const token = await deps.github.installationToken(repo.installationId, repo.githubRepoId, { pull_requests: "read", checks: "read", statuses: "read" });
  if (!token) return { snapshot: previous, fate: "unknown" };
  const pull = await deps.github.getPull(token, repo, row.pullNumber);
  if (!pull) return { snapshot: previous, fate: "unknown" };
  if (pull.merged) return { snapshot: previous, fate: "merged" };
  if (pull.state !== "open") return { snapshot: previous, fate: "closed" };

  const [files, runs, statuses] = await Promise.all([
    deps.github.listPullFiles(token, repo, row.pullNumber),
    deps.github.listCheckRuns(token, repo, pull.headSha),
    deps.github.combinedStatus(token, repo, pull.headSha),
  ]);

  // Written once per commit, by the AI or from facts: looking at a card again never calls the AI again.
  let summary = previous && previous.summarySha === pull.headSha ? { lines: previous.summary, source: previous.summarySource } : null;
  if (!summary) {
    let written: string[] | null = null;
    if (deps.summarizer && files.length > 0) {
      // A workspace cannot make us call the AI without end; past the limit the card shows facts.
      const allowed = await consumeRate(db, `cardSummary:${row.orgId}`, RATE_RULES.cardSummary, now).then(
        () => true,
        () => false,
      );
      if (allowed) written = await deps.summarizer.summarize({ title, files });
    }
    summary = written ? { lines: written, source: "ai" } : { lines: fallbackSummary(files), source: "facts" };
  }

  const snapshot: CardSnapshot = {
    headSha: pull.headSha,
    nodeId: pull.nodeId,
    draft: pull.draft,
    mergeable: pull.mergeable,
    additions: pull.additions,
    deletions: pull.deletions,
    fileCount: Math.max(pull.changedFiles, files.length),
    truncated: pull.changedFiles > files.length,
    files: files.slice(0, MAX_FILES_KEPT).map((file) => ({ path: file.path.slice(0, 1_000), additions: file.additions, deletions: file.deletions })),
    protectedHits: protectedHits(
      files.map((file) => file.path),
      effectivePatterns(repo.protectedPaths),
    ).length,
    checks: combineChecks(runs, statuses),
    summary: summary.lines,
    summarySource: summary.source,
    summarySha: pull.headSha,
  };
  await db.update(requests).set({ card: snapshot, cardAt: now }).where(eq(requests.id, row.id));
  return { snapshot, fate: "open" };
}
