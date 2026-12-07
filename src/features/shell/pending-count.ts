"use client";

import { useSyncExternalStore } from "react";

/**
 * How many cards wait in the deck, shared between the deck (which knows) and
 * the navigation (which shows it). Kept for the tab's lifetime so the count
 * is still there on the Team and Settings screens.
 */
const KEY = "buildswipe.pending";
const listeners = new Set<() => void>();
let current: number | null = null;

function read(): number {
  if (current !== null) return current;
  let stored = 0;
  try {
    stored = Number(window.sessionStorage.getItem(KEY)) || 0;
  } catch {
    // Storage can be unavailable (private mode): the count just starts at 0.
  }
  current = stored;
  return stored;
}

export function setPendingCount(count: number): void {
  if (read() === count) return;
  current = count;
  try {
    window.sessionStorage.setItem(KEY, String(count));
  } catch {
    // See above.
  }
  // The icon on the Home Screen shows the same number, where supported.
  if ("setAppBadge" in navigator) {
    const update = count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge();
    update.catch(() => {});
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePendingCount(): number {
  return useSyncExternalStore(subscribe, read, () => 0);
}
