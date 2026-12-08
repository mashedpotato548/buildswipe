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
import { clearDeck, loadDeck, SAMPLE_DECK_KEY, saveDeck } from "./deck-storage";
import { DecisionError, sendSampleDecision, type DecisionSender } from "./send-decision";
import type { DeckCard, DecisionAction, RejectReason } from "./types";

function newDecisionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export type DeckOptions = {
  /** Where this deck's waiting decisions are saved on the device. */
  storageKey?: string;
  /** How a decision reaches the server. */
  sender?: DecisionSender;
};

/**
 * Connects the pure deck reducer to the real world: the clock (undo window,
 * "Later"), the device storage, and the network.
 */
export function useDeck(cards: DeckCard[], { storageKey = SAMPLE_DECK_KEY, sender = sendSampleDecision }: DeckOptions = {}) {
  // This hook only ever runs in the browser (the deck is rendered behind
  // `use(browser())`), so the saved state and the clock can be read up front.
  const [state, dispatch] = useReducer(deckReducer, cards, (initial) => {
    const fresh = initialDeckState(initial);
    const saved = loadDeck(storageKey);
    return saved ? deckReducer(fresh, { type: "hydrate", saved, now: Date.now() }) : fresh;
  });
  const [now, setNow] = useState(() => Date.now());
  const inFlight = useRef(new Set<string>());
  const stateRef = useRef(state);
  const senderRef = useRef(sender);

  useEffect(() => {
    senderRef.current = sender;
  }, [sender]);

  useEffect(() => {
    stateRef.current = state;
    saveDeck(toPersisted(state), storageKey);
  }, [state, storageKey]);

  // The list of cards is the server's: when it changes, the deck follows.
  const shown = useRef(cards);
  useEffect(() => {
    if (shown.current === cards) return;
    shown.current = cards;
    dispatch({ type: "syncCards", cards });
  }, [cards]);

  const send = useCallback((decision: PendingDecision, keepalive = false) => {
    if (inFlight.current.has(decision.id)) return;
    inFlight.current.add(decision.id);
    dispatch({ type: "sending", ids: [decision.id] });
    senderRef
      .current(decision, { keepalive })
      .then((reply) => {
        if (reply.outcome === "blocked") dispatch({ type: "refused", id: decision.id, blockers: reply.blockers });
        else if (reply.outcome === "gone") dispatch({ type: "gone", id: decision.id });
        else dispatch({ type: "sent", id: decision.id });
      })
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
    clearDeck(storageKey);
    dispatch({ type: "reset" });
    setNow(Date.now());
  }, [storageKey]);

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
