"use client";

import { use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import { AnimatePresence, useMotionValue } from "motion/react";
import { QaPlayer } from "@/features/qa/qa-player";
import { setPendingCount } from "@/features/shell/pending-count";
import { m } from "@/i18n";
import { ActionBar, DeckStatus, EmptyDeck, LaterButton } from "./deck-pieces";
import { ChangesSheet, FilesSheet, RejectSheet } from "./decision-sheets";
import { canMerge } from "./merge-rules";
import { SwipeCard, type ExitMap, type SwipeCardHandle } from "./swipe-card";
import type { DeckCard, DecisionAction, QaCriterion } from "./types";
import { useDeck, type DeckOptions } from "./use-deck";

type Panel =
  | { kind: "reject" | "changes" | "files" | "qa"; cardId: string }
  | null;

const BLOCKED_NOTICE_MS = 6_000;

function buzz() {
  // A short tick on validation, where the browser allows it.
  if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(12);
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/**
 * The Validator's deck (PROMPT_MVP §6.9): one card at a time, phone first.
 * Swipe right to merge, left to reject, up to request changes. Every gesture
 * has a button and a key.
 */
export function Deck({
  cards,
  sample = false,
  reportPending = false,
  options,
  loadQa,
}: {
  cards: DeckCard[];
  sample?: boolean;
  /** Share the number of waiting cards with the navigation and the app icon. */
  reportPending?: boolean;
  /** Where decisions are saved and sent. Without it: the sample deck. */
  options?: DeckOptions;
  /**
   * Recordings whose links live a few minutes are asked for when the player
   * opens. Without it, the card already carries its recordings.
   */
  loadQa?: (card: DeckCard) => Promise<QaCriterion[]>;
}) {
  // Browser only: the deck depends on what is saved on this device and on the
  // clock. On the server this suspends and the skeleton is sent instead.
  use(browser());
  const deck = useDeck(cards, options);
  const { queue, state, decide, later, undo, showBlocked, dismissNotice } = deck;
  const lift = useMotionValue(0);
  const topRef = useRef<SwipeCardHandle>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [loadedQa, setLoadedQa] = useState<{ cardId: string; criteria: QaCriterion[] } | null>(null);

  const top = queue[0];
  const next = queue[1];
  const topId = top?.id;

  // How each departed card should leave the screen.
  const exits = useMemo<ExitMap>(() => {
    const map: Record<string, ExitMap[string]> = {};
    for (const snooze of state.snoozed) map[snooze.cardId] = "later";
    for (const decision of state.pending) map[decision.cardId] = decision.action;
    for (const [cardId, action] of Object.entries(state.done)) map[cardId] = action;
    return map;
  }, [state.snoozed, state.pending, state.done]);

  useEffect(() => {
    lift.set(0);
  }, [topId, lift]);

  const waiting = queue.length;
  useEffect(() => {
    if (reportPending) setPendingCount(waiting);
  }, [reportPending, waiting]);

  const attempt = useCallback(
    (action: DecisionAction) => {
      if (!top) return;
      if (action === "merge") {
        if (!canMerge(top)) {
          topRef.current?.nudgeBlocked();
          showBlocked(top.id);
          return;
        }
        buzz();
        decide(top.id, "merge");
        return;
      }
      setPanel({ kind: action, cardId: top.id });
    },
    [top, decide, showBlocked],
  );

  /** Called by the card when a swipe resolves. */
  const onSwipe = useCallback(
    (action: DecisionAction) => {
      if (!top) return;
      if (action === "merge") {
        buzz();
        decide(top.id, "merge");
      } else {
        setPanel({ kind: action, cardId: top.id });
      }
    },
    [top, decide],
  );

  const setAside = useCallback(() => {
    if (top) later(top.id);
  }, [top, later]);

  // Keyboard: arrows decide, L sets aside, Z undoes. Subscribed before paint,
  // so a key pressed the instant the deck appears is never missed.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (panel || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      switch (event.key) {
        case "ArrowRight":
          attempt("merge");
          break;
        case "ArrowLeft":
          attempt("reject");
          break;
        case "ArrowUp":
          attempt("changes");
          break;
        case "l":
        case "L":
          setAside();
          break;
        case "z":
        case "Z":
          undo();
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    // Capture phase: a sheet that is still closing keeps the focus for a moment and
    // stops the keys it receives; a key pressed right after "Close" must not be lost.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [panel, attempt, setAside, undo]);

  // "Why it can't be merged" fades on its own; an error stays until dismissed.
  const notice = state.notice;
  useEffect(() => {
    if (notice?.kind !== "blocked") return;
    const timer = window.setTimeout(dismissNotice, BLOCKED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, dismissNotice]);

  const panelCard = panel ? state.cards.find((card) => card.id === panel.cardId) : undefined;

  const openQa = useCallback(
    (card: DeckCard) => {
      if (!loadQa) {
        setPanel({ kind: "qa", cardId: card.id });
        return;
      }
      // The player opens once the links to the recordings are there (they live a few minutes).
      const show = (criteria: QaCriterion[]) => {
        setLoadedQa({ cardId: card.id, criteria });
        setPanel({ kind: "qa", cardId: card.id });
      };
      loadQa(card)
        .then(show)
        .catch(() => show(card.qa));
    },
    [loadQa],
  );
  const qaCriteria = panel?.kind === "qa" ? (loadedQa?.cardId === panel.cardId ? loadedQa.criteria : (panelCard?.qa ?? [])) : [];
  const closePanel = (open: boolean) => {
    if (!open) setPanel(null);
  };

  return (
    <div
      data-deck-root
      data-ready
      className="mx-auto flex h-full w-full max-w-card flex-col px-2 pb-[max(16px,env(safe-area-inset-bottom))]"
    >
      <div className="flex h-8 shrink-0 items-center gap-1">
        <DeckStatus
          count={queue.length}
          now={deck.now}
          undoable={deck.undoable}
          notice={notice}
          onUndo={undo}
          onDismiss={dismissNotice}
        />
        {notice?.kind === "error" || notice?.kind === "gone" ? null : <LaterButton disabled={!top} onClick={setAside} />}
      </div>

      {/* The stack. The bottom margin leaves room for the card underneath to peek. */}
      <div className="relative mb-2.5 min-h-0 flex-1">
        {queue.length === 0 ? (
          <EmptyDeck
            snoozedCount={deck.snoozedCount}
            onWakeSnoozed={deck.wakeSnoozed}
            onReset={sample ? deck.reset : undefined}
          />
        ) : null}
        <AnimatePresence custom={exits} initial={false}>
          {next ? (
            <SwipeCard
              key={next.id}
              card={next}
              now={deck.now}
              role="next"
              lift={lift}
              mergeBlocked={!canMerge(next)}
              onSwipe={onSwipe}
              onBlocked={() => showBlocked(next.id)}
              onOpenQa={() => openQa(next)}
              onShowFiles={() => setPanel({ kind: "files", cardId: next.id })}
            />
          ) : null}
          {top ? (
            <SwipeCard
              key={top.id}
              ref={topRef}
              card={top}
              now={deck.now}
              role="top"
              lift={lift}
              mergeBlocked={!canMerge(top)}
              onSwipe={onSwipe}
              onBlocked={() => showBlocked(top.id)}
              onOpenQa={() => openQa(top)}
              onShowFiles={() => setPanel({ kind: "files", cardId: top.id })}
            />
          ) : null}
        </AnimatePresence>
      </div>

      <ActionBar
        disabled={!top}
        onReject={() => attempt("reject")}
        onChanges={() => attempt("changes")}
        onMerge={() => attempt("merge")}
      />
      <p className="mt-1 hidden text-center text-small text-muted pointer-fine:block">
        {m.deck.shortcuts}
      </p>

      <RejectSheet
        key={`reject-${panel?.kind === "reject" ? panel.cardId : "idle"}`}
        open={panel?.kind === "reject"}
        onOpenChange={closePanel}
        onConfirm={(reason, note) => {
          if (panel?.kind !== "reject") return;
          buzz();
          decide(panel.cardId, "reject", { reason, note });
          setPanel(null);
        }}
      />
      <ChangesSheet
        key={`changes-${panel?.kind === "changes" ? panel.cardId : "idle"}`}
        open={panel?.kind === "changes"}
        onOpenChange={closePanel}
        onConfirm={(note) => {
          if (panel?.kind !== "changes") return;
          buzz();
          decide(panel.cardId, "changes", { note });
          setPanel(null);
        }}
      />
      <FilesSheet
        open={panel?.kind === "files"}
        onOpenChange={closePanel}
        files={panel?.kind === "files" ? (panelCard?.files ?? []) : []}
      />
      <QaPlayer
        open={panel?.kind === "qa"}
        onOpenChange={closePanel}
        title={panelCard?.title ?? ""}
        criteria={qaCriteria}
      />
    </div>
  );
}
