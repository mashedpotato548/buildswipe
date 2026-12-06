import { describe, expect, it } from "vitest";
import {
  LATER_MS,
  UNDO_WINDOW_MS,
  deckReducer,
  initialDeckState,
  selectDue,
  selectNextWake,
  selectQueue,
  selectSnoozedCount,
  selectUndoable,
  toPersisted,
  type DeckEvent,
  type DeckState,
} from "@/features/deck/deck-state";
import { parsePersistedDeck } from "@/features/deck/deck-storage";
import type { DeckCard } from "@/features/deck/types";

function card(id: string, over: Partial<DeckCard> = {}): DeckCard {
  return {
    id,
    title: `Card ${id}`,
    requester: "Sara",
    repo: "acme/app",
    sentAt: "2026-01-01T00:00:00.000Z",
    changes: ["One change"],
    qa: [],
    risk: { level: "low", reasons: [] },
    checks: "passing",
    hasConflict: false,
    additions: 1,
    deletions: 0,
    files: [{ path: "a.ts", additions: 1, deletions: 0 }],
    previewUrl: "/p",
    githubUrl: "/g",
    ...over,
  };
}

const T0 = 1_000_000;
const cards = [card("a"), card("b"), card("c")];

function run(state: DeckState, ...events: DeckEvent[]): DeckState {
  return events.reduce(deckReducer, state);
}

function ids(state: DeckState, now: number): string[] {
  return selectQueue(state, now).map((c) => c.id);
}

describe("deciding", () => {
  it("removes the card from the queue at once and waits before sending", () => {
    const state = run(initialDeckState(cards), {
      type: "decide",
      id: "d1",
      cardId: "a",
      action: "merge",
      now: T0,
    });
    expect(ids(state, T0)).toEqual(["b", "c"]);
    expect(selectDue(state, T0 + UNDO_WINDOW_MS - 1)).toEqual([]);
    expect(selectDue(state, T0 + UNDO_WINDOW_MS).map((d) => d.id)).toEqual(["d1"]);
  });

  it("can be undone during the window: the card is back on top", () => {
    const state = run(
      initialDeckState(cards),
      { type: "decide", id: "d1", cardId: "a", action: "merge", now: T0 },
      { type: "undo", now: T0 + 2_000 },
    );
    expect(ids(state, T0 + 2_000)).toEqual(["a", "b", "c"]);
    expect(state.pending).toEqual([]);
  });

  it("cannot be undone once the window is over", () => {
    const decided = run(initialDeckState(cards), {
      type: "decide",
      id: "d1",
      cardId: "a",
      action: "merge",
      now: T0,
    });
    expect(selectUndoable(decided, T0 + UNDO_WINDOW_MS + 1)).toBeNull();
    const after = run(decided, { type: "undo", now: T0 + UNDO_WINDOW_MS + 1 });
    expect(after.pending).toHaveLength(1);
  });

  it("cannot be undone once it is being sent", () => {
    const state = run(
      initialDeckState(cards),
      { type: "decide", id: "d1", cardId: "a", action: "merge", now: T0 },
      { type: "sending", ids: ["d1"] },
      { type: "undo", now: T0 + 1 },
    );
    expect(state.pending).toHaveLength(1);
  });

  it("undoes the most recent decision first", () => {
    const state = run(
      initialDeckState(cards),
      { type: "decide", id: "d1", cardId: "a", action: "merge", now: T0 },
      { type: "decide", id: "d2", cardId: "b", action: "merge", now: T0 + 1_000 },
      { type: "undo", now: T0 + 1_500 },
    );
    expect(state.pending.map((p) => p.id)).toEqual(["d1"]);
    expect(ids(state, T0 + 1_500)).toEqual(["b", "c"]);
  });

  it("never holds two decisions for one card (double tap, repeated key)", () => {
    const state = run(
      initialDeckState(cards),
      { type: "decide", id: "d1", cardId: "a", action: "merge", now: T0 },
      { type: "decide", id: "d2", cardId: "a", action: "reject", reason: "duplicate", now: T0 + 10 },
      { type: "decide", id: "d1", cardId: "b", action: "merge", now: T0 + 20 },
    );
    expect(state.pending.map((p) => [p.id, p.cardId, p.action])).toEqual([["d1", "a", "merge"]]);
  });

  it("moves a sent decision to done, exactly once", () => {
    const state = run(
      initialDeckState(cards),
      { type: "decide", id: "d1", cardId: "a", action: "merge", now: T0 },
      { type: "sending", ids: ["d1"] },
      { type: "sent", id: "d1" },
      { type: "sent", id: "d1" },
    );
    expect(state.done).toEqual({ a: "merge" });
    expect(state.pending).toEqual([]);
    // A done card can't be decided again.
    const again = run(state, { type: "decide", id: "d9", cardId: "a", action: "merge", now: T0 + 9_000 });
    expect(again.pending).toEqual([]);
  });

  it("puts the card back with an explanation when sending fails", () => {
    const state = run(
      initialDeckState(cards),
      { type: "decide", id: "d1", cardId: "a", action: "merge", now: T0 },
      { type: "sending", ids: ["d1"] },
      { type: "failed", id: "d1", cause: "network" },
    );
    expect(ids(state, T0 + 6_000)).toEqual(["a", "b", "c"]);
    expect(state.notice).toEqual({ kind: "error", cardId: "a", cause: "network" });
    expect(state.done).toEqual({});
  });
});

describe("rules enforced by the reducer itself", () => {
  it("refuses to merge a blocked card and says why", () => {
    const blocked = [card("x", { checks: "failing" }), card("y")];
    const state = run(initialDeckState(blocked), {
      type: "decide",
      id: "d1",
      cardId: "x",
      action: "merge",
      now: T0,
    });
    expect(state.pending).toEqual([]);
    expect(state.notice).toEqual({
      kind: "blocked",
      cardId: "x",
      blockers: [{ kind: "checks_failing" }],
    });
    expect(ids(state, T0)).toEqual(["x", "y"]);
  });

  it("still lets a blocked card be rejected or sent back for changes", () => {
    const blocked = [card("x", { checks: "failing" })];
    const rejected = run(initialDeckState(blocked), {
      type: "decide",
      id: "d1",
      cardId: "x",
      action: "reject",
      reason: "tooRisky",
      now: T0,
    });
    expect(rejected.pending).toHaveLength(1);
  });

  it("requires a reason or a note to reject", () => {
    const base = initialDeckState(cards);
    const none = run(base, { type: "decide", id: "d1", cardId: "a", action: "reject", now: T0 });
    const blank = run(base, { type: "decide", id: "d1", cardId: "a", action: "reject", note: "  ", now: T0 });
    const quick = run(base, { type: "decide", id: "d1", cardId: "a", action: "reject", reason: "notNeeded", now: T0 });
    const typed = run(base, { type: "decide", id: "d1", cardId: "a", action: "reject", note: " Not now ", now: T0 });
    expect(none.pending).toEqual([]);
    expect(blank.pending).toEqual([]);
    expect(quick.pending[0]).toMatchObject({ action: "reject", reason: "notNeeded" });
    expect(typed.pending[0]).toMatchObject({ action: "reject", note: "Not now" });
  });

  it("requires a note to request changes", () => {
    const base = initialDeckState(cards);
    const none = run(base, { type: "decide", id: "d1", cardId: "a", action: "changes", now: T0 });
    const typed = run(base, { type: "decide", id: "d1", cardId: "a", action: "changes", note: "Move the button", now: T0 });
    expect(none.pending).toEqual([]);
    expect(typed.pending[0]).toMatchObject({ action: "changes", note: "Move the button" });
  });
});

describe("later", () => {
  it("hides the card for 30 minutes, then brings it back", () => {
    const state = run(initialDeckState(cards), { type: "later", cardId: "a", now: T0 });
    expect(ids(state, T0 + 1)).toEqual(["b", "c"]);
    expect(selectSnoozedCount(state, T0 + 1)).toBe(1);
    expect(ids(state, T0 + LATER_MS - 1)).toEqual(["b", "c"]);
    expect(ids(state, T0 + LATER_MS)).toEqual(["a", "b", "c"]);
    expect(selectSnoozedCount(state, T0 + LATER_MS)).toBe(0);
  });

  it("brings the card back as soon as it changes", () => {
    const snoozed = run(initialDeckState(cards), { type: "later", cardId: "a", now: T0 });
    const changed = [card("a", { checks: "failing" }), card("b"), card("c")];
    const state = run(snoozed, { type: "syncCards", cards: changed });
    expect(ids(state, T0 + 1)).toEqual(["a", "b", "c"]);
  });

  it("stays hidden when a refresh brings the same card", () => {
    const snoozed = run(initialDeckState(cards), { type: "later", cardId: "a", now: T0 });
    const state = run(snoozed, { type: "syncCards", cards: [card("a"), card("b"), card("c")] });
    expect(ids(state, T0 + 1)).toEqual(["b", "c"]);
  });

  it("can be undone for a few seconds", () => {
    const snoozed = run(initialDeckState(cards), { type: "later", cardId: "a", now: T0 });
    expect(selectUndoable(snoozed, T0 + 1_000)?.kind).toBe("later");
    const undone = run(snoozed, { type: "undo", now: T0 + 1_000 });
    expect(ids(undone, T0 + 1_000)).toEqual(["a", "b", "c"]);
    expect(selectUndoable(snoozed, T0 + UNDO_WINDOW_MS + 1)).toBeNull();
  });

  it("can all be brought back at once", () => {
    const state = run(
      initialDeckState(cards),
      { type: "later", cardId: "a", now: T0 },
      { type: "later", cardId: "b", now: T0 },
      { type: "wakeSnoozed" },
    );
    expect(ids(state, T0 + 1)).toEqual(["a", "b", "c"]);
  });
});

describe("clock", () => {
  it("knows when to wake up next", () => {
    const base = initialDeckState(cards);
    expect(selectNextWake(base, T0)).toBeNull();
    const decided = run(base, { type: "decide", id: "d1", cardId: "a", action: "merge", now: T0 });
    expect(selectNextWake(decided, T0)).toBe(T0 + UNDO_WINDOW_MS);
    const snoozed = run(base, { type: "later", cardId: "a", now: T0 });
    expect(selectNextWake(snoozed, T0)).toBe(T0 + UNDO_WINDOW_MS);
    expect(selectNextWake(snoozed, T0 + UNDO_WINDOW_MS + 1)).toBe(T0 + LATER_MS);
  });
});

describe("saved on the device", () => {
  it("survives a round trip through storage", () => {
    const state = run(
      initialDeckState(cards),
      { type: "decide", id: "d1", cardId: "a", action: "reject", reason: "tooRisky", note: "No", now: T0 },
      { type: "later", cardId: "b", now: T0 },
    );
    const saved = parsePersistedDeck(JSON.stringify(toPersisted(state)));
    expect(saved).not.toBeNull();
    const restored = run(initialDeckState(cards), { type: "hydrate", saved: saved!, now: T0 + 100 });
    expect(restored.pending).toEqual(state.pending);
    expect(ids(restored, T0 + 100)).toEqual(["c"]);
  });

  it("re-sends a decision that was mid-flight when the page closed, with the same id", () => {
    const state = run(
      initialDeckState(cards),
      { type: "decide", id: "d1", cardId: "a", action: "merge", now: T0 },
      { type: "sending", ids: ["d1"] },
    );
    const saved = parsePersistedDeck(JSON.stringify(toPersisted(state)))!;
    const restored = run(initialDeckState(cards), { type: "hydrate", saved, now: T0 + 60_000 });
    expect(selectDue(restored, T0 + 60_000).map((d) => d.id)).toEqual(["d1"]);
  });

  it("drops saved entries for cards that no longer exist", () => {
    const state = run(initialDeckState(cards), {
      type: "decide",
      id: "d1",
      cardId: "a",
      action: "merge",
      now: T0,
    });
    const saved = parsePersistedDeck(JSON.stringify(toPersisted(state)))!;
    const restored = run(initialDeckState([card("z")]), { type: "hydrate", saved, now: T0 });
    expect(restored.pending).toEqual([]);
  });

  it("ignores unreadable or tampered storage", () => {
    expect(parsePersistedDeck(null)).toBeNull();
    expect(parsePersistedDeck("not json")).toBeNull();
    expect(parsePersistedDeck("[]")).toBeNull();
    const tampered = JSON.stringify({
      pending: [{ id: "d1", cardId: "a", action: "delete-everything", decidedAt: 1, executeAt: 2, status: "waiting" }],
      done: { a: "nonsense" },
      snoozed: [{ cardId: 4 }],
    });
    expect(parsePersistedDeck(tampered)).toEqual({ pending: [], done: {}, snoozed: [] });
  });
});
