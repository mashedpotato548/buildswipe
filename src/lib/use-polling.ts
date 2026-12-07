"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `tick` every `intervalMs` while `active` and the page is visible
 * (PROMPT_MVP §5: tracking screens refresh by polling every 5 seconds; no
 * long-lived connection).
 */
export function usePolling(tick: () => void | Promise<void>, intervalMs: number, active = true): void {
  const latest = useRef(tick);
  useEffect(() => {
    latest.current = tick;
  });
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (!document.hidden) void latest.current();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, active]);
}

export const POLL_MS = 5_000;
