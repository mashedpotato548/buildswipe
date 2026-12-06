import { describe, expect, it } from "vitest";
import {
  horizontalThreshold,
  isInEdgeZone,
  resolveSwipe,
  rubberBand,
  swipeProgress,
  verticalThreshold,
} from "@/features/deck/swipe";

const phone = { width: 360, height: 520 };
const still = { vx: 0, vy: 0 };

describe("resolveSwipe", () => {
  it("returns the card when the drag is short and slow", () => {
    expect(resolveSwipe({ dx: 40, dy: 0, ...still }, phone)).toBeNull();
    expect(resolveSwipe({ dx: -40, dy: 0, ...still }, phone)).toBeNull();
    expect(resolveSwipe({ dx: 0, dy: -40, ...still }, phone)).toBeNull();
  });

  it("merges on a long drag to the right, rejects to the left", () => {
    const far = horizontalThreshold(phone) + 1;
    expect(resolveSwipe({ dx: far, dy: 0, ...still }, phone)).toBe("merge");
    expect(resolveSwipe({ dx: -far, dy: 0, ...still }, phone)).toBe("reject");
  });

  it("requests changes on a long drag up, never on a drag down", () => {
    const far = verticalThreshold(phone) + 1;
    expect(resolveSwipe({ dx: 0, dy: -far, ...still }, phone)).toBe("changes");
    expect(resolveSwipe({ dx: 0, dy: far, ...still }, phone)).toBeNull();
    expect(resolveSwipe({ dx: 0, dy: 300, vx: 0, vy: 3000 }, phone)).toBeNull();
  });

  it("triggers on a short but fast flick (distance and speed together)", () => {
    expect(resolveSwipe({ dx: 45, dy: 0, vx: 900, vy: 0 }, phone)).toBe("merge");
    expect(resolveSwipe({ dx: -45, dy: 0, vx: -900, vy: 0 }, phone)).toBe("reject");
    expect(resolveSwipe({ dx: 0, dy: -45, vx: 0, vy: -900 }, phone)).toBe("changes");
  });

  it("ignores speed alone: the finger must really have travelled", () => {
    expect(resolveSwipe({ dx: 5, dy: 0, vx: 4000, vy: 0 }, phone)).toBeNull();
    expect(resolveSwipe({ dx: 0, dy: -5, vx: 0, vy: -4000 }, phone)).toBeNull();
  });

  it("returns the card when the flick goes against the drag (a change of mind)", () => {
    expect(resolveSwipe({ dx: 90, dy: 0, vx: -2500, vy: 0 }, phone)).toBeNull();
  });

  it("follows the dominant direction on a diagonal", () => {
    expect(resolveSwipe({ dx: 200, dy: -60, ...still }, phone)).toBe("merge");
    expect(resolveSwipe({ dx: 60, dy: -200, ...still }, phone)).toBe("changes");
  });
});

describe("swipeProgress", () => {
  it("goes from 0 to 1 and never beyond", () => {
    expect(swipeProgress(0, 0, phone)).toBe(0);
    expect(swipeProgress(horizontalThreshold(phone) / 2, 0, phone)).toBeCloseTo(0.5);
    expect(swipeProgress(5000, 0, phone)).toBe(1);
    expect(swipeProgress(0, -5000, phone)).toBe(1);
  });

  it("does not count a drag down", () => {
    expect(swipeProgress(0, 300, phone)).toBe(0);
  });
});

describe("rubberBand", () => {
  it("follows less and less and never passes the limit", () => {
    const a = rubberBand(50, 64);
    const b = rubberBand(200, 64);
    const c = rubberBand(5000, 64);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(50);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeLessThan(64);
  });

  it("is zero for no movement", () => {
    expect(rubberBand(0, 64)).toBe(0);
    expect(rubberBand(-10, 64)).toBe(0);
  });
});

describe("isInEdgeZone", () => {
  it("leaves the screen edges to the browser", () => {
    expect(isInEdgeZone(5, 360)).toBe(true);
    expect(isInEdgeZone(355, 360)).toBe(true);
    expect(isInEdgeZone(180, 360)).toBe(false);
  });
});
