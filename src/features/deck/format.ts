import { m } from "@/i18n";
import type { MergeBlocker } from "./types";

/** "12 min ago", "3 h ago", "2 days ago". */
export function formatAge(sentAtIso: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(sentAtIso)) / 60_000));
  if (minutes < 1) return m.card.age.now;
  if (minutes < 60) return m.card.age.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return m.card.age.hours(hours);
  return m.card.age.days(Math.floor(hours / 24));
}

/** "0:07", to the nearest second. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function describeBlocker(blocker: MergeBlocker): string {
  switch (blocker.kind) {
    case "checks_failing":
      return m.deck.blocked.checksFailing;
    case "checks_pending":
      return m.deck.blocked.checksPending;
    case "conflict":
      return m.deck.blocked.conflict;
    case "head_moved":
      return m.deck.blocked.headMoved;
    case "github_refused":
      return m.deck.blocked.githubRefused;
    case "qa_failed":
      return m.deck.blocked.qaFailed(blocker.count);
  }
}
