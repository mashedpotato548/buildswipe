import { mergeBlockers } from "./merge-rules";
import type {
  DeckCard,
  DecisionAction,
  MergeBlocker,
  RejectReason,
} from "./types";

/**
 * The deck's memory, as one pure reducer (unit-tested).
 *
 * Promises it keeps (PROMPT_MVP §6.9):
 * - a decision waits `UNDO_WINDOW_MS` before anything is sent, and can be
 *   undone during that time;
 * - a decision is never lost: waiting decisions are saved on the device and
 *   sent on the next visit if the page was closed;
 * - a decision is never executed twice: each one carries a unique id that the
 *   server uses as an idempotency key, and a card can hold one decision only;
 * - "Later" hides a card for 30 minutes, or until the card changes.
 */

export const UNDO_WINDOW_MS = 5_000;
export const LATER_MS = 30 * 60 * 1_000;

export type PendingDecision = {
  /** Idempotency key. */
  id: string;
  cardId: string;
  action: DecisionAction;
  reason?: RejectReason;
  note?: string;
  decidedAt: number;
  /** Nothing is sent before this time. */
  executeAt: number;
  status: "waiting" | "sending";
};

export type Snooze = {
  cardId: string;
  snoozedAt: number;
  until: number;
  /** Fingerprint of the card when it was set aside. */
  signature: string;
};

export type DeckNotice =
  | { kind: "blocked"; cardId: string; blockers: MergeBlocker[] }
  /** Someone else decided first, or the request went back to the agent: there is nothing left to decide. */
  | { kind: "gone"; cardId: string }
  | { kind: "error"; cardId: string; cause: "network" | "server" };

export type DeckState = {
  cards: DeckCard[];
  pending: PendingDecision[];
  done: Record<string, DecisionAction>;
  snoozed: Snooze[];
  notice: DeckNotice | null;
};

export type PersistedDeck = Pick<DeckState, "pending" | "done" | "snoozed">;

export type DeckEvent =
  | {
      type: "decide";
      id: string;
      cardId: string;
      action: DecisionAction;
      reason?: RejectReason;
      note?: string;
      now: number;
    }
  | { type: "later"; cardId: string; now: number }
  | { type: "undo"; now: number }
  | { type: "blocked"; cardId: string }
  | { type: "sending"; ids: string[] }
  | { type: "sent"; id: string }
  | { type: "failed"; id: string; cause: "network" | "server" }
  /** The server re-applied the merge rules and said no: the card comes back with the reasons. */
  | { type: "refused"; id: string; blockers: MergeBlocker[] }
  /** The server says this card no longer waits for a decision. */
  | { type: "gone"; id: string }
  | { type: "dismissNotice" }
  | { type: "wakeSnoozed" }
  | { type: "syncCards"; cards: DeckCard[] }
  | { type: "hydrate"; saved: PersistedDeck; now: number }
  | { type: "reset" };

export function initialDeckState(cards: DeckCard[]): DeckState {
  return { cards, pending: [], done: {}, snoozed: [], notice: null };
}

/** Changes whenever something a Validator would care about changes. */
export function cardSignature(card: DeckCard): string {
  return JSON.stringify([
    card.checks,
    card.hasConflict,
    card.headMoved ?? false,
    card.additions,
    card.deletions,
    card.files.length,
    card.changes,
    card.risk.level,
    card.qa.map((c) => [c.id, c.result]),
  ]);
}

function isSnoozed(state: DeckState, card: DeckCard, now: number): boolean {
  return state.snoozed.some(
    (s) => s.cardId === card.id && s.until > now && s.signature === cardSignature(card),
  );
}

/** Cards waiting for a decision, in order. The first one is on top. */
export function selectQueue(state: DeckState, now: number): DeckCard[] {
  const held = new Set(state.pending.map((p) => p.cardId));
  return state.cards.filter(
    (card) => !(card.id in state.done) && !held.has(card.id) && !isSnoozed(state, card, now),
  );
}

/** Cards currently set aside with "Later". */
export function selectSnoozedCount(state: DeckState, now: number): number {
  return state.cards.filter(
    (card) => !(card.id in state.done) && isSnoozed(state, card, now),
  ).length;
}

export type Undoable =
  | { kind: "decision"; decision: PendingDecision; card: DeckCard | undefined; expiresAt: number }
  | { kind: "later"; snooze: Snooze; card: DeckCard | undefined; expiresAt: number };

/** The most recent thing that can still be undone, if any. */
export function selectUndoable(state: DeckState, now: number): Undoable | null {
  const byId = new Map(state.cards.map((c) => [c.id, c]));
  const candidates: Array<Undoable & { at: number }> = [];
  for (const decision of state.pending) {
    if (decision.status === "waiting" && decision.executeAt > now) {
      candidates.push({
        kind: "decision",
        decision,
        card: byId.get(decision.cardId),
        expiresAt: decision.executeAt,
        at: decision.decidedAt,
      });
    }
  }
  for (const snooze of state.snoozed) {
    const expiresAt = snooze.snoozedAt + UNDO_WINDOW_MS;
    if (expiresAt > now) {
      candidates.push({
        kind: "later",
        snooze,
        card: byId.get(snooze.cardId),
        expiresAt,
        at: snooze.snoozedAt,
      });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.at - a.at);
  const { at: _at, ...latest } = candidates[0];
  void _at;
  return latest;
}

/** Waiting decisions whose undo window is over: time to send them. */
export function selectDue(state: DeckState, now: number): PendingDecision[] {
  return state.pending.filter((p) => p.status === "waiting" && p.executeAt <= now);
}

/** The next moment at which the visible state changes on its own. */
export function selectNextWake(state: DeckState, now: number): number | null {
  const times: number[] = [];
  for (const p of state.pending) if (p.status === "waiting") times.push(p.executeAt);
  for (const s of state.snoozed) {
    if (s.until > now) times.push(s.until);
    const undoEnd = s.snoozedAt + UNDO_WINDOW_MS;
    if (undoEnd > now) times.push(undoEnd);
  }
  return times.length ? Math.min(...times) : null;
}

/** Whether a decision carries the explanation it needs. */
export function isDecisionComplete(
  action: DecisionAction,
  reason: RejectReason | undefined,
  note: string | undefined,
): boolean {
  const hasNote = Boolean(note && note.trim().length > 0);
  if (action === "reject") return Boolean(reason) || hasNote;
  if (action === "changes") return hasNote;
  return true;
}

export function deckReducer(state: DeckState, event: DeckEvent): DeckState {
  switch (event.type) {
    case "decide": {
      const card = selectQueue(state, event.now).find((c) => c.id === event.cardId);
      // Unknown, already decided or set aside: nothing to do. This is what
      // makes a double tap or a repeated key press harmless.
      if (!card) return state;
      if (state.pending.some((p) => p.id === event.id)) return state;
      if (!isDecisionComplete(event.action, event.reason, event.note)) return state;
      if (event.action === "merge") {
        const blockers = mergeBlockers(card);
        if (blockers.length > 0) {
          return { ...state, notice: { kind: "blocked", cardId: card.id, blockers } };
        }
      }
      const note = event.note?.trim();
      const decision: PendingDecision = {
        id: event.id,
        cardId: card.id,
        action: event.action,
        ...(event.reason ? { reason: event.reason } : {}),
        ...(note ? { note } : {}),
        decidedAt: event.now,
        executeAt: event.now + UNDO_WINDOW_MS,
        status: "waiting",
      };
      return { ...state, pending: [...state.pending, decision], notice: null };
    }

    case "later": {
      const card = selectQueue(state, event.now).find((c) => c.id === event.cardId);
      if (!card) return state;
      const snooze: Snooze = {
        cardId: card.id,
        snoozedAt: event.now,
        until: event.now + LATER_MS,
        signature: cardSignature(card),
      };
      return {
        ...state,
        snoozed: [...state.snoozed.filter((s) => s.cardId !== card.id), snooze],
        notice: null,
      };
    }

    case "undo": {
      const target = selectUndoable(state, event.now);
      if (!target) return state;
      if (target.kind === "decision") {
        return {
          ...state,
          pending: state.pending.filter((p) => p.id !== target.decision.id),
        };
      }
      return {
        ...state,
        snoozed: state.snoozed.filter((s) => s.cardId !== target.snooze.cardId),
      };
    }

    case "blocked": {
      const card = state.cards.find((c) => c.id === event.cardId);
      if (!card) return state;
      const blockers = mergeBlockers(card);
      if (blockers.length === 0) return state;
      return { ...state, notice: { kind: "blocked", cardId: card.id, blockers } };
    }

    case "sending": {
      const ids = new Set(event.ids);
      return {
        ...state,
        pending: state.pending.map((p) =>
          ids.has(p.id) && p.status === "waiting" ? { ...p, status: "sending" } : p,
        ),
      };
    }

    case "sent": {
      const decision = state.pending.find((p) => p.id === event.id);
      if (!decision) return state;
      return {
        ...state,
        pending: state.pending.filter((p) => p.id !== event.id),
        done: { ...state.done, [decision.cardId]: decision.action },
      };
    }

    case "failed": {
      const decision = state.pending.find((p) => p.id === event.id);
      if (!decision) return state;
      // The card goes back into the deck, with an explanation.
      return {
        ...state,
        pending: state.pending.filter((p) => p.id !== event.id),
        notice: { kind: "error", cardId: decision.cardId, cause: event.cause },
      };
    }

    case "refused": {
      const decision = state.pending.find((p) => p.id === event.id);
      if (!decision) return state;
      return {
        ...state,
        pending: state.pending.filter((p) => p.id !== event.id),
        notice: { kind: "blocked", cardId: decision.cardId, blockers: event.blockers },
      };
    }

    case "gone": {
      const decision = state.pending.find((p) => p.id === event.id);
      if (!decision) return state;
      return {
        ...state,
        pending: state.pending.filter((p) => p.id !== event.id),
        done: { ...state.done, [decision.cardId]: decision.action },
        notice: { kind: "gone", cardId: decision.cardId },
      };
    }

    case "dismissNotice":
      return state.notice ? { ...state, notice: null } : state;

    case "wakeSnoozed":
      return state.snoozed.length ? { ...state, snoozed: [] } : state;

    case "syncCards": {
      const byId = new Map(event.cards.map((c) => [c.id, c]));
      return {
        ...state,
        cards: event.cards,
        // A card that changed comes back at once.
        snoozed: state.snoozed.filter((s) => {
          const card = byId.get(s.cardId);
          return card !== undefined && cardSignature(card) === s.signature;
        }),
        // A decision on a card that is no longer listed has nothing left to act on.
        pending: state.pending.filter((p) => p.status === "sending" || byId.has(p.cardId)),
      };
    }

    case "hydrate": {
      const known = new Set(state.cards.map((c) => c.id));
      const pending = event.saved.pending
        .filter((p) => known.has(p.cardId))
        // A decision that was mid-flight when the page closed is sent again
        // with the same id; the server ignores the duplicate.
        .map((p): PendingDecision =>
          p.status === "sending" ? { ...p, status: "waiting", executeAt: event.now } : p,
        );
      const done: Record<string, DecisionAction> = {};
      for (const [cardId, action] of Object.entries(event.saved.done)) {
        if (known.has(cardId)) done[cardId] = action;
      }
      return {
        ...state,
        pending,
        done,
        snoozed: event.saved.snoozed.filter((s) => known.has(s.cardId)),
      };
    }

    case "reset":
      return initialDeckState(state.cards);
  }
}

export function toPersisted(state: DeckState): PersistedDeck {
  return { pending: state.pending, done: state.done, snoozed: state.snoozed };
}
