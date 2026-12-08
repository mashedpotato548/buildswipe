import type { PersistedDeck } from "./deck-state";
import { REJECT_REASONS } from "./types";

/**
 * Saves the deck's waiting decisions on the device, so a decision survives a
 * closed tab or a lost connection. Anything unreadable is ignored rather than
 * trusted.
 */
export const SAMPLE_DECK_KEY = "buildswipe.deck.v1";

/** One saved deck per workspace on a device: a decision taken in one never reaches another. */
export function workspaceDeckKey(slug: string): string {
  return `buildswipe.deck.v2.${slug}`;
}

const ACTIONS = new Set(["merge", "reject", "changes"]);
const REASONS = new Set<string>(REJECT_REASONS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parsePersistedDeck(raw: string | null): PersistedDeck | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const { pending, done, snoozed } = data;
  if (!Array.isArray(pending) || !isRecord(done) || !Array.isArray(snoozed)) return null;

  const result: PersistedDeck = { pending: [], done: {}, snoozed: [] };

  for (const p of pending) {
    if (
      isRecord(p) &&
      typeof p.id === "string" &&
      typeof p.cardId === "string" &&
      typeof p.action === "string" &&
      ACTIONS.has(p.action) &&
      typeof p.decidedAt === "number" &&
      typeof p.executeAt === "number" &&
      (p.status === "waiting" || p.status === "sending") &&
      (p.reason === undefined || (typeof p.reason === "string" && REASONS.has(p.reason))) &&
      (p.note === undefined || typeof p.note === "string")
    ) {
      result.pending.push(p as PersistedDeck["pending"][number]);
    }
  }
  for (const [cardId, action] of Object.entries(done)) {
    if (typeof action === "string" && ACTIONS.has(action)) {
      result.done[cardId] = action as PersistedDeck["done"][string];
    }
  }
  for (const s of snoozed) {
    if (
      isRecord(s) &&
      typeof s.cardId === "string" &&
      typeof s.snoozedAt === "number" &&
      typeof s.until === "number" &&
      typeof s.signature === "string"
    ) {
      result.snoozed.push(s as PersistedDeck["snoozed"][number]);
    }
  }
  return result;
}

export function loadDeck(key: string = SAMPLE_DECK_KEY): PersistedDeck | null {
  try {
    return parsePersistedDeck(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function saveDeck(deck: PersistedDeck, key: string = SAMPLE_DECK_KEY): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(deck));
  } catch {
    // Private mode or full storage: the deck still works for this visit.
  }
}

export function clearDeck(key: string = SAMPLE_DECK_KEY): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}
