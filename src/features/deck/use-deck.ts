"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  deckReducer,
  initialDeckState,
  selectDue,
  selectNextWake,
  selectQueue,
  selectSnoozedCount,
  selectUndoable,
  toPersisted,
  type PendingDecision,
} from "./deck-state";
import { clearDeck, loadDeck, saveDeck } from "./deck-storage";
import { DecisionError, sendDecision } from "./send-decision";
import type { DeckCard, DecisionAction, RejectReason } from "./types";

function newDecisionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Connects the pure deck reducer to the real world: the clock (undo window,
 * "Later"), the device storage, and the network.
 */
export function useDeck(cards: DeckCard[]) {
  // This hook only ever runs in the browser (the deck is rendered behind
  // `use(browser())`), so the saved state and the clock can be read up front.
  const [state, dispatch] = useReducer(deckReducer, cards, (initial) => {
    const fresh = initialDeckState(initial);
    const saved = loadDeck();
    return saved ? deckReducer(fresh, { type: "hydrate", saved, now: Date.now() }) : fresh;
  });
  const [now, setNow] = useState(() => Date.now());
  const inFlight = useRef(new Set<string>());
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
    saveDeck(toPersisted(state));
  }, [state]);

  const send = useCallback((decision: PendingDecision, keepalive = false) => {
    if (inFlight.current.has(decision.id)) return;
    inFlight.current.add(decision.id);
    dispatch({ type: "sending", ids: [decision.id] });
    sendDecision(decision, { keepalive })
      .then(() => dispatch({ type: "sent", id: decision.id }))
      .catch((error: unknown) => {
        const cause = error instanceof DecisionError ? error.cause : "server";
        dispatch({ type: "failed", id: decision.id, cause });
      })
      .finally(() => inFlight.current.delete(decision.id));
  }, []);

  // Send decisions whose undo window has closed.
  useEffect(() => {
    for (const decision of selectDue(state, now)) send(decision);
  }, [state, now, send]);

  // Wake up exactly when something is due (end of an undo window, end of a "Later").
  useEffect(() => {
    const next = selectNextWake(state, now);
    if (next === null) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()) + 16);
    return () => window.clearTimeout(timer);
  }, [state, now]);

  // Leaving the page ends the chance to undo: send what is waiting right away.
  // If that fails, the saved copy is sent on the next visit.
  useEffect(() => {
    const flush = () => {
      for (const decision of stateRef.current.pending) {
        if (decision.status === "waiting") send(decision, true);
      }
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [send]);

  const queue = useMemo(() => selectQueue(state, now), [state, now]);
  const undoable = useMemo(() => selectUndoable(state, now), [state, now]);
  const snoozedCount = useMemo(() => selectSnoozedCount(state, now), [state, now]);

  const decide = useCallback(
    (cardId: string, action: DecisionAction, extra: { reason?: RejectReason; note?: string } = {}) => {
      const t = Date.now();
      setNow(t);
      dispatch({ type: "decide", id: newDecisionId(), cardId, action, ...extra, now: t });
    },
    [],
  );

  const later = useCallback((cardId: string) => {
    const t = Date.now();
    setNow(t);
    dispatch({ type: "later", cardId, now: t });
  }, []);

  const undo = useCallback(() => {
    const t = Date.now();
    setNow(t);
    dispatch({ type: "undo", now: t });
  }, []);

  const showBlocked = useCallback((cardId: string) => dispatch({ type: "blocked", cardId }), []);
  const dismissNotice = useCallback(() => dispatch({ type: "dismissNotice" }), []);
  const wakeSnoozed = useCallback(() => dispatch({ type: "wakeSnoozed" }), []);

  const reset = useCallback(() => {
    clearDeck();
    dispatch({ type: "reset" });
    setNow(Date.now());
  }, []);

  return {
    now,
    state,
    queue,
    undoable,
    snoozedCount,
    decide,
    later,
    undo,
    showBlocked,
    dismissNotice,
    wakeSnoozed,
    reset,
  };
}

export type DeckController = ReturnType<typeof useDeck>;
