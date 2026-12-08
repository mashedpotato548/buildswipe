"use client";

import { motion } from "motion/react";
import { ArrowLeft, ArrowRight, ArrowUp, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Status } from "@/components/ui/status";
import { m } from "@/i18n";
import { UNDO_WINDOW_MS, type DeckNotice, type Undoable } from "./deck-state";
import { describeBlocker } from "./format";

/**
 * The line above the deck. It says one thing at a time, by priority:
 * an error, why a merge was refused, what can be undone, or how many cards wait.
 */
export function DeckStatus({
  count,
  now,
  undoable,
  notice,
  onUndo,
  onDismiss,
}: {
  count: number;
  now: number;
  undoable: Undoable | null;
  notice: DeckNotice | null;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  if (notice?.kind === "error") {
    return (
      <div role="alert" data-testid="deck-error" className="flex min-w-0 flex-1 items-center gap-1.5">
        <div className="min-w-0 flex-1 text-small">
          <Status tone="negative">{m.deck.error.title}</Status>
          <p className="text-muted">{m.deck.error[notice.cause]}</p>
        </div>
        <Button size="sm" onClick={onDismiss}>
          {m.deck.error.dismiss}
        </Button>
      </div>
    );
  }

  if (notice?.kind === "gone") {
    return (
      <div role="status" data-testid="deck-gone" className="flex min-w-0 flex-1 items-center gap-1.5">
        <div className="min-w-0 flex-1 text-small">
          <p className="font-semibold">{m.deck.gone.title}</p>
          <p className="text-muted">{m.deck.gone.body}</p>
        </div>
        <Button size="sm" onClick={onDismiss}>
          {m.deck.error.dismiss}
        </Button>
      </div>
    );
  }

  if (notice?.kind === "blocked") {
    return (
      <div role="status" data-testid="deck-blocked" className="min-w-0 flex-1 text-small">
        <Status tone="negative">{m.deck.blocked.title}</Status>
        <p className="text-muted">{notice.blockers.map(describeBlocker).join(" ")}</p>
      </div>
    );
  }

  if (undoable) {
    const label =
      undoable.kind === "later" ? m.deck.undo.later : m.deck.undo[undoable.decision.action];
    const remaining = Math.max(0, undoable.expiresAt - now);
    const undoKey = undoable.kind === "later" ? undoable.snooze.cardId : undoable.decision.id;
    return (
      <div data-testid="deck-undo" className="relative flex min-w-0 flex-1 items-center gap-1.5">
        <div role="status" className="min-w-0 flex-1 text-small">
          <p className="font-semibold">{label}</p>
          <p className="truncate text-muted">{undoable.card?.title}</p>
        </div>
        <Button size="sm" onClick={onUndo} data-testid="undo">
          {m.deck.actions.undo}
        </Button>
        {/* The time left to undo: a line that shortens. */}
        <motion.div
          key={undoKey}
          aria-hidden
          className="absolute inset-x-0 -bottom-1 h-px origin-left bg-text rtl:origin-right"
          initial={{ scaleX: remaining / UNDO_WINDOW_MS }}
          animate={{ scaleX: 0 }}
          transition={{ duration: remaining / 1000, ease: "linear" }}
        />
      </div>
    );
  }

  return (
    <p role="status" data-testid="deck-count" className="min-w-0 flex-1 text-small text-muted">
      {count > 0 ? m.deck.pending(count) : null}
    </p>
  );
}

/** Every gesture has a button (accessibility). The arrows teach the gestures. */
export function ActionBar({
  disabled,
  onReject,
  onChanges,
  onMerge,
}: {
  disabled: boolean;
  onReject: () => void;
  onChanges: () => void;
  onMerge: () => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-1">
      <Button disabled={disabled} onClick={onReject} data-testid="action-reject" className="px-1">
        <ArrowLeft aria-hidden size={16} className="text-muted rtl:rotate-180" />
        {m.deck.actions.reject}
      </Button>
      <Button
        disabled={disabled}
        onClick={onChanges}
        aria-label={m.deck.actions.changes}
        data-testid="action-changes"
        className="px-1"
      >
        <ArrowUp aria-hidden size={16} className="text-muted" />
        {m.deck.actions.changesShort}
      </Button>
      <Button
        variant="primary"
        disabled={disabled}
        onClick={onMerge}
        data-testid="action-merge"
        className="px-1"
      >
        {m.deck.actions.merge}
        <ArrowRight aria-hidden size={16} className="rtl:rotate-180" />
      </Button>
    </div>
  );
}

export function LaterButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <Button variant="quiet" size="sm" disabled={disabled} onClick={onClick} data-testid="action-later" className="-me-1 px-1">
      <Clock aria-hidden size={16} />
      {m.deck.actions.later}
    </Button>
  );
}

/** Shown while the deck loads. Same outline as a real card. */
export function CardSkeleton() {
  return (
    <div
      data-testid="deck-skeleton"
      aria-hidden
      className="flex h-full flex-col gap-2 rounded-base border bg-surface p-2.5"
    >
      <div className="flex flex-col gap-1">
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-2 w-3/5" />
      </div>
      <div className="flex flex-1 flex-col gap-1 pt-1">
        <Skeleton className="h-2 w-1/4" />
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-2 w-11/12" />
        <Skeleton className="h-2 w-3/4" />
      </div>
      <div className="flex flex-col gap-1.5 border-t pt-1.5">
        <Skeleton className="h-2 w-2/5" />
        <Skeleton className="h-2 w-3/5" />
        <Skeleton className="h-2 w-1/2" />
      </div>
      <div className="grid grid-cols-2 gap-1">
        <Skeleton className="h-5" />
        <Skeleton className="h-5" />
      </div>
    </div>
  );
}

export function EmptyDeck({
  snoozedCount,
  onWakeSnoozed,
  onReset,
}: {
  snoozedCount: number;
  onWakeSnoozed?: () => void;
  onReset?: () => void;
}) {
  return (
    <div data-testid="deck-empty" className="flex h-full flex-col items-center justify-center gap-1 text-center">
      <h1 className="text-display font-semibold">{m.deck.empty.title}</h1>
      <p className="max-w-card text-muted">{m.deck.empty.body}</p>
      {snoozedCount > 0 ? (
        <div className="mt-2 flex flex-col items-center gap-1">
          <p className="text-small text-muted">{m.deck.empty.snoozed(snoozedCount)}</p>
          <Button size="sm" onClick={onWakeSnoozed} data-testid="wake-snoozed">
            {m.deck.empty.showSnoozed}
          </Button>
        </div>
      ) : null}
      {onReset ? (
        <div className="mt-3 flex items-center gap-1 text-small text-muted">
          <span>{m.deck.demo.label}</span>
          <button
            type="button"
            onClick={onReset}
            data-testid="reset-demo"
            className="rounded-base font-semibold text-text underline underline-offset-4 active:opacity-60"
          >
            {m.deck.demo.reset}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The whole deck screen while it loads: same layout, nothing to press yet. */
export function DeckLoading() {
  const noop = () => {};
  return (
    <div
      data-deck-root
      className="mx-auto flex h-full w-full max-w-card flex-col px-2 pb-[max(16px,env(safe-area-inset-bottom))]"
    >
      <div className="flex h-8 shrink-0 items-center">
        <Skeleton className="h-2 w-1/3" />
      </div>
      <div className="relative mb-2.5 min-h-0 flex-1">
        <CardSkeleton />
      </div>
      <ActionBar disabled onReject={noop} onChanges={noop} onMerge={noop} />
    </div>
  );
}
