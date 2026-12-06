import type { DecisionAction } from "./types";

/**
 * Swipe decision maths (PROMPT_MVP §5.2). Pure functions, unit-tested.
 *
 * A swipe triggers on distance AND speed together: we look at where the card
 * would land if it kept gliding for a short moment (`PROJECTION_SEC`). A slow
 * long drag and a short fast flick both trigger; a short slow drag returns.
 */

export type SwipeSample = {
  /** Displacement from the resting position, in px. Right and down are positive. */
  dx: number;
  dy: number;
  /** Velocity at release, in px per second. */
  vx: number;
  vy: number;
};

export type SwipeBounds = { width: number; height: number };

/** How far ahead we project the release velocity. */
export const PROJECTION_SEC = 0.18;
/** The finger must really have moved this far in the direction of the decision. */
export const MIN_TRAVEL_PX = 24;
/** Movement below this is a tap, not a drag. */
export const DRAG_SLOP_PX = 6;
/** Touches starting this close to a screen edge belong to the browser's back gesture. */
export const EDGE_GUARD_PX = 20;

export function horizontalThreshold(bounds: SwipeBounds): number {
  return Math.min(140, Math.max(72, bounds.width * 0.32));
}

export function verticalThreshold(bounds: SwipeBounds): number {
  return Math.min(140, Math.max(72, bounds.height * 0.2));
}

/** Which decision a release maps to, or `null` when the card should return. */
export function resolveSwipe(sample: SwipeSample, bounds: SwipeBounds): DecisionAction | null {
  const projX = sample.dx + sample.vx * PROJECTION_SEC;
  const projY = sample.dy + sample.vy * PROJECTION_SEC;

  if (Math.abs(projX) >= Math.abs(projY)) {
    if (Math.abs(projX) < horizontalThreshold(bounds)) return null;
    // The flick must go the same way the finger travelled.
    if (Math.sign(projX) !== Math.sign(sample.dx)) return null;
    if (Math.abs(sample.dx) < MIN_TRAVEL_PX) return null;
    return projX > 0 ? "merge" : "reject";
  }

  // Vertical: only upwards means something. Downwards always returns.
  if (projY >= 0 || sample.dy >= 0) return null;
  if (-projY < verticalThreshold(bounds)) return null;
  if (-sample.dy < MIN_TRAVEL_PX) return null;
  return "changes";
}

/**
 * 0 → 1 progress towards a decision while dragging. Drives the hint intensity
 * and how far the next card has risen.
 */
export function swipeProgress(dx: number, dy: number, bounds: SwipeBounds): number {
  const h = Math.abs(dx) / horizontalThreshold(bounds);
  const v = dy < 0 ? -dy / verticalThreshold(bounds) : 0;
  return Math.min(1, Math.max(h, v));
}

/**
 * Rubber-band resistance: the further you pull, the less the card follows,
 * never exceeding `limit`. Used for directions that mean nothing (down) or are
 * not allowed right now (merge on a blocked card).
 */
export function rubberBand(distance: number, limit: number): number {
  if (distance <= 0 || limit <= 0) return 0;
  const c = 0.55;
  return (distance * limit * c) / (limit + c * distance);
}

/** True when a touch starts inside the browser's edge-swipe zone. */
export function isInEdgeZone(clientX: number, viewportWidth: number): boolean {
  return clientX < EDGE_GUARD_PX || clientX > viewportWidth - EDGE_GUARD_PX;
}
