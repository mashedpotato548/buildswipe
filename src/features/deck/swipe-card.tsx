"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
  type MotionValue,
  type Variants,
} from "motion/react";
import { ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { m } from "@/i18n";
import { cn } from "@/lib/cn";
import { CardFace } from "./card-face";
import {
  DRAG_SLOP_PX,
  horizontalThreshold,
  isInEdgeZone,
  resolveSwipe,
  rubberBand,
  swipeProgress,
  verticalThreshold,
  type SwipeBounds,
} from "./swipe";
import type { DeckCard, DecisionAction } from "./types";

/** How a card leaves the deck. */
export type ExitKind = DecisionAction | "later";
export type ExitMap = Readonly<Record<string, ExitKind | undefined>>;

export type SwipeCardHandle = {
  /** A short push-and-return, used when a merge is not allowed. */
  nudgeBlocked: () => void;
};

const SPRING_BACK = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 } as const;
const SPRING_RISE = { type: "spring", stiffness: 380, damping: 32 } as const;
const SPRING_OUT = { type: "spring", stiffness: 190, damping: 30, mass: 0.8 } as const;

type DragSession = {
  pointerId: number;
  originX: number;
  originY: number;
  active: boolean;
  bounds: SwipeBounds;
  rawDx: number;
  rawDy: number;
  /** Recent raw positions, to measure the release speed ourselves. */
  trail: Array<{ t: number; x: number; y: number }>;
};

function releaseVelocity(
  trail: DragSession["trail"],
  releasedAt: number,
): { vx: number; vy: number } {
  const last = trail[trail.length - 1];
  // A finger that rested before lifting has no speed.
  if (!last || releasedAt - last.t > 80) return { vx: 0, vy: 0 };
  // Compare with a sample 40–160 ms old: recent enough to be the flick,
  // old enough not to be noise.
  let ref = trail[0];
  for (const sample of trail) {
    if (last.t - sample.t >= 40) ref = sample;
    else break;
  }
  const elapsed = last.t - ref.t;
  if (elapsed < 16 || elapsed > 160) return { vx: 0, vy: 0 };
  return { vx: ((last.x - ref.x) / elapsed) * 1000, vy: ((last.y - ref.y) / elapsed) * 1000 };
}

/**
 * One card of the deck.
 *
 * The finger drives two motion values directly (`x`, `y`): no React render
 * happens during a gesture and only `transform` and `opacity` change, so the
 * browser can keep the card on the compositor.
 */
export function SwipeCard({
  ref,
  card,
  now,
  role,
  lift,
  mergeBlocked,
  onSwipe,
  onBlocked,
  onOpenQa,
  onShowFiles,
}: {
  ref?: Ref<SwipeCardHandle>;
  card: DeckCard;
  now: number;
  role: "top" | "next";
  /** 0 → 1, shared with the deck: how far the top card is towards a decision. */
  lift: MotionValue<number>;
  mergeBlocked: boolean;
  onSwipe: (action: DecisionAction) => void;
  onBlocked: () => void;
  onOpenQa: () => void;
  onShowFiles: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const isTop = role === "top";

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-320, 0, 320], reduced ? [0, 0, 0] : [-9, 0, 9]);

  // 0 = resting underneath, 1 = on top.
  const pose = useMotionValue(isTop ? 1 : 0);
  const scale = useTransform(pose, [0, 1], [0.95, 1]);
  const sink = useTransform(pose, [0, 1], [10, 0]);

  const shadow = useMotionValue(0);
  const hintMerge = useMotionValue(0);
  const hintReject = useMotionValue(0);
  const hintChanges = useMotionValue(0);

  const session = useRef<DragSession | null>(null);
  const suppressClick = useRef(false);
  const roleRef = useRef(role);

  useEffect(() => {
    roleRef.current = role;
    if (role === "top") {
      if (reduced) pose.set(1);
      else animate(pose, 1, SPRING_RISE);
    }
  }, [role, pose, reduced]);

  // While underneath, rise as the card above is dragged away.
  useMotionValueEvent(lift, "change", (value) => {
    if (roleRef.current === "next") pose.set(value);
  });

  const settle = useCallback(
    (velocity: { vx: number; vy: number } = { vx: 0, vy: 0 }) => {
      if (reduced) {
        x.set(0);
        y.set(0);
        lift.set(0);
      } else {
        animate(x, 0, { ...SPRING_BACK, velocity: velocity.vx });
        animate(y, 0, { ...SPRING_BACK, velocity: velocity.vy });
        animate(lift, 0, SPRING_BACK);
      }
      animate(shadow, 0, { duration: 0.15 });
      animate(hintMerge, 0, { duration: 0.12 });
      animate(hintReject, 0, { duration: 0.12 });
      animate(hintChanges, 0, { duration: 0.12 });
    },
    [reduced, x, y, lift, shadow, hintMerge, hintReject, hintChanges],
  );

  useImperativeHandle(
    ref,
    () => ({
      nudgeBlocked: () => {
        if (reduced) return;
        animate(x, [0, 28, 0], { duration: 0.36, ease: [0.22, 1, 0.36, 1] });
      },
    }),
    [reduced, x],
  );

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!isTop || !event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // Leave the screen edges to the browser's "back" gesture.
    if (event.pointerType === "touch" && isInEdgeZone(event.clientX, window.innerWidth)) return;

    suppressClick.current = false;
    x.stop();
    y.stop();
    const element = event.currentTarget;
    session.current = {
      pointerId: event.pointerId,
      originX: event.clientX - x.get(),
      originY: event.clientY - y.get(),
      active: false,
      // Layout size, read once here and never during the gesture.
      bounds: { width: element.offsetWidth, height: element.offsetHeight },
      rawDx: 0,
      rawDy: 0,
      trail: [],
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = session.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const rawDx = event.clientX - drag.originX;
    const rawDy = event.clientY - drag.originY;

    if (!drag.active) {
      if (Math.hypot(rawDx, rawDy) < DRAG_SLOP_PX) return;
      drag.active = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      animate(shadow, 1, { duration: 0.15 });
    }

    drag.rawDx = rawDx;
    drag.rawDy = rawDy;
    drag.trail.push({ t: event.timeStamp, x: rawDx, y: rawDy });
    if (drag.trail.length > 12) drag.trail.shift();

    // Down means nothing; right is refused while the card can't be merged.
    const dy = rawDy > 0 ? rubberBand(rawDy, 72) : rawDy;
    const dx = rawDx > 0 && mergeBlocked ? rubberBand(rawDx, 64) : rawDx;
    x.set(dx);
    y.set(dy);

    lift.set(swipeProgress(dx, dy, drag.bounds));

    const h = Math.abs(dx) / horizontalThreshold(drag.bounds);
    const v = dy < 0 ? -dy / verticalThreshold(drag.bounds) : 0;
    if (h >= v) {
      hintMerge.set(dx > 0 && !mergeBlocked ? Math.min(1, h) : 0);
      hintReject.set(dx < 0 ? Math.min(1, h) : 0);
      hintChanges.set(0);
    } else {
      hintMerge.set(0);
      hintReject.set(0);
      hintChanges.set(Math.min(1, v));
    }
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const drag = session.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    session.current = null;
    if (!drag.active) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const velocity = releaseVelocity(drag.trail, event.timeStamp);
    const action = cancelled
      ? null
      : resolveSwipe({ dx: drag.rawDx, dy: drag.rawDy, ...velocity }, drag.bounds);

    if (action === "merge" && mergeBlocked) {
      settle();
      onBlocked();
      return;
    }
    if (action === "merge") {
      // The card leaves from where it is; the deck removes it and the exit
      // animation carries on with the finger's speed.
      animate(shadow, 0, { duration: 0.2 });
      onSwipe("merge");
      return;
    }
    // Reject and "request changes" need a few words first: the card comes
    // back to rest and a sheet opens. It leaves once the words are confirmed.
    settle(action ? undefined : velocity);
    if (action) onSwipe(action);
  }

  const variants: Variants = {
    enter: { opacity: 0 },
    rest: { opacity: 1, transition: { duration: 0.18 } },
    exit: (exits: ExitMap | undefined) => {
      const kind = exits?.[card.id];
      const fade = { duration: reduced ? 0.12 : 0.24, ease: "easeOut" } as const;
      if (reduced || kind === undefined) return { opacity: 0, transition: fade };
      const width = Math.max(320, typeof window === "undefined" ? 400 : window.innerWidth * 0.9);
      const height = typeof window === "undefined" ? 800 : window.innerHeight;
      switch (kind) {
        case "merge":
          return { x: width * 1.25, opacity: 0, transition: { x: SPRING_OUT, opacity: fade } };
        case "reject":
          return { x: -width * 1.25, opacity: 0, transition: { x: SPRING_OUT, opacity: fade } };
        case "changes":
          return { y: -height * 0.7, opacity: 0, transition: { y: SPRING_OUT, opacity: fade } };
        case "later":
          return { y: 24, opacity: 0, transition: { duration: 0.2, ease: "easeOut" } };
      }
    },
  };

  return (
    <motion.div
      data-testid="deck-card"
      data-role={role}
      data-card-id={card.id}
      inert={!isTop}
      aria-hidden={!isTop}
      className={cn(
        "absolute inset-0 touch-none select-none will-change-transform",
        isTop ? "z-20 cursor-grab active:cursor-grabbing" : "z-10",
      )}
      style={{ x, y, rotate }}
      variants={variants}
      initial="enter"
      animate="rest"
      exit="exit"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endDrag(event, false)}
      onPointerCancel={(event) => endDrag(event, true)}
      onDragStart={(event) => event.preventDefault()}
      onClickCapture={(event) => {
        if (suppressClick.current) {
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <motion.div
        className="relative h-full origin-bottom rounded-base border bg-surface"
        style={{ scale, y: sink }}
      >
        {/* The only shadow in the product: under the card being dragged. */}
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-base shadow-drag"
          style={{ opacity: shadow }}
        />
        <div className="relative h-full overflow-hidden rounded-base bg-surface">
          <CardFace
            card={card}
            now={now}
            interactive={isTop}
            onOpenQa={onOpenQa}
            onShowFiles={onShowFiles}
          />
        </div>
        {isTop ? (
          <>
            <Hint opacity={hintMerge} tone="text-positive border-positive" position="start-1.5 top-1.5">
              {m.deck.hints.merge}
              <ArrowRight aria-hidden size={16} className="rtl:rotate-180" />
            </Hint>
            <Hint opacity={hintReject} tone="text-negative border-negative" position="end-1.5 top-1.5">
              <ArrowLeft aria-hidden size={16} className="rtl:rotate-180" />
              {m.deck.hints.reject}
            </Hint>
            <Hint
              opacity={hintChanges}
              tone="text-text border-text"
              position="bottom-1.5 inset-x-0 mx-auto w-fit"
            >
              <ArrowUp aria-hidden size={16} />
              {m.deck.hints.changes}
            </Hint>
          </>
        ) : null}
      </motion.div>
    </motion.div>
  );
}

function Hint({
  opacity,
  tone,
  position,
  children,
}: {
  opacity: MotionValue<number>;
  tone: string;
  position: string;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      aria-hidden
      data-testid="swipe-hint"
      className={cn(
        "pointer-events-none absolute flex h-4 items-center gap-0.5 rounded-base border bg-surface px-1.5 text-small font-semibold",
        tone,
        position,
      )}
      style={{ opacity }}
    >
      {children}
    </motion.div>
  );
}
