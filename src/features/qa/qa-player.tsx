"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Tabs } from "@base-ui/react/tabs";
import { useReducedMotion } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Maximize,
  Minimize,
  Pause,
  Play,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Status, type Tone } from "@/components/ui/status";
import { formatClock } from "@/features/deck/format";
import { orderForReview } from "@/features/deck/merge-rules";
import type { QaCriterion, QaResult } from "@/features/deck/types";
import { m } from "@/i18n";
import { cn } from "@/lib/cn";

const resultTone: Record<QaResult, Tone> = {
  passed: "positive",
  failed: "negative",
  blocked: "caution",
};
const resultIcon: Record<QaResult, LucideIcon> = {
  passed: CircleCheck,
  failed: CircleX,
  blocked: TriangleAlert,
};
const resultText: Record<QaResult, string> = {
  passed: "text-positive",
  failed: "text-negative",
  blocked: "text-caution",
};
const resultFill: Record<QaResult, string> = {
  passed: "bg-positive",
  failed: "bg-negative",
  blocked: "bg-caution",
};

/**
 * The QA player (PROMPT_MVP §6.7): one recording per acceptance criterion,
 * failures first. Tap the picture to play or pause, step through criteria,
 * go full screen. Used by Requesters and Validators alike.
 */
export function QaPlayer({
  open,
  onOpenChange,
  title,
  criteria,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  criteria: QaCriterion[];
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Popup
          data-testid="qa-player"
          className="fixed inset-0 z-50 flex flex-col bg-bg outline-none transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0"
        >
          <header className="mx-auto flex w-full max-w-player items-center gap-1 px-2 pb-1 pt-[max(8px,env(safe-area-inset-top))]">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-small text-muted">{m.qa.title}</Dialog.Title>
              <Dialog.Description className="truncate font-semibold">{title}</Dialog.Description>
            </div>
            <Dialog.Close
              aria-label={m.qa.close}
              data-testid="qa-close"
              className="-me-1 inline-flex size-6 shrink-0 items-center justify-center rounded-base text-muted transition-opacity hover:text-text active:opacity-60"
            >
              <X aria-hidden size={20} />
            </Dialog.Close>
          </header>
          {criteria.length > 0 ? <PlayerBody criteria={criteria} /> : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PlayerBody({ criteria }: { criteria: QaCriterion[] }) {
  const ordered = orderForReview(criteria);
  const [index, setIndex] = useState(0);
  const current = ordered[Math.min(index, ordered.length - 1)];

  const go = useCallback(
    (next: number) => setIndex(Math.max(0, Math.min(ordered.length - 1, next))),
    [ordered.length],
  );

  return (
    <Tabs.Root
      value={current.id}
      onValueChange={(value) => go(ordered.findIndex((c) => c.id === value))}
      className="mx-auto flex min-h-0 w-full max-w-player flex-1 flex-col"
    >
      <Tabs.List
        aria-label={m.qa.title}
        className="flex shrink-0 gap-1 overflow-x-auto px-2 py-1 [scrollbar-width:none]"
      >
        {ordered.map((criterion, i) => {
          const Icon = resultIcon[criterion.result];
          return (
            <Tabs.Tab
              key={criterion.id}
              value={criterion.id}
              data-testid="qa-tab"
              data-result={criterion.result}
              aria-label={`${m.qa.criterion(i + 1, ordered.length)}, ${m.qa.result[criterion.result]}`}
              className="inline-flex h-5 shrink-0 items-center gap-0.5 rounded-base border bg-surface px-1.5 text-small font-semibold text-muted transition-opacity active:opacity-60 data-active:border-text data-active:text-text"
            >
              <Icon aria-hidden size={16} className={resultText[criterion.result]} />
              <span>{i + 1}</span>
            </Tabs.Tab>
          );
        })}
      </Tabs.List>

      <Tabs.Panel
        key={current.id}
        value={current.id}
        className="flex min-h-0 flex-1 flex-col outline-none"
      >
        <Recording
          criterion={current}
          position={index + 1}
          total={ordered.length}
          onPrevious={index > 0 ? () => go(index - 1) : undefined}
          onNext={index < ordered.length - 1 ? () => go(index + 1) : undefined}
        />
      </Tabs.Panel>
    </Tabs.Root>
  );
}

function Recording({
  criterion,
  position,
  total,
  onPrevious,
  onNext,
}: {
  criterion: QaCriterion;
  position: number;
  total: number;
  onPrevious?: () => void;
  onNext?: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  // A test can have a verdict and no recording (it was blocked before the browser opened, or the file is gone).
  const missing = criterion.videoUrl === "";
  const duration = Math.max(criterion.durationSec, 0.1);

  // Start as soon as the recording is shown, unless the person prefers less motion.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || reduced) return;
    video.play().catch(() => {
      // Autoplay refused: the play button is right there.
    });
  }, [reduced]);

  // The progress line follows the video frame by frame, without React.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const video = videoRef.current;
      const fill = fillRef.current;
      if (video && fill) {
        const total = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
        fill.style.transform = `scaleX(${Math.min(1, video.currentTime / total)})`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const syncFill = (seconds: number) => {
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, seconds / duration))})`;
    }
  };

  const toggle = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.ended) video.currentTime = 0;
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const seek = (seconds: number, thenPlay = false) => {
    const video = videoRef.current;
    if (!video) return;
    const target = Math.max(0, Math.min(duration - 0.05, seconds));
    video.currentTime = target;
    setTime(target);
    syncFill(target);
    if (thenPlay) video.play().catch(() => {});
  };

  const toggleFullscreen = () => {
    const stage = stageRef.current;
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (stage && typeof stage.requestFullscreen === "function") {
      stage.requestFullscreen().catch(() => {});
    } else {
      // iPhone Safari: only the video itself can go full screen.
      video?.webkitEnterFullscreen?.();
    }
  };

  const activeStep = criterion.steps.reduce(
    (active, step, i) => (time + 0.05 >= step.atSec ? i : active),
    -1,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-2">
        <div
          ref={stageRef}
          className="group relative overflow-hidden rounded-base border bg-surface fullscreen:flex fullscreen:items-center fullscreen:rounded-none fullscreen:border-0 fullscreen:bg-scrim"
        >
          {failed || missing ? (
            <div className="flex aspect-8/5 items-center justify-center p-2 text-center text-small text-muted" data-testid="qa-no-video">
              {missing ? m.qa.noVideo : m.qa.videoError}
            </div>
          ) : (
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? m.qa.pause : m.qa.play}
              data-testid="qa-stage"
              className="relative block w-full"
            >
              <video
                ref={videoRef}
                data-testid="qa-video"
                className="block aspect-8/5 w-full bg-surface object-contain"
                src={criterion.videoUrl}
                poster={criterion.posterUrl || undefined}
                muted
                playsInline
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => {
                  setPlaying(false);
                  setTime(duration);
                  syncFill(duration);
                }}
                onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
                onError={() => setFailed(true)}
              />
              <span
                aria-hidden
                className={cn(
                  "absolute inset-0 m-auto flex size-7 items-center justify-center rounded-base border bg-surface text-text transition-opacity duration-150",
                  playing ? "opacity-0" : "opacity-100",
                )}
              >
                <Play size={24} />
              </span>
            </button>
          )}
          <div
            role="slider"
            tabIndex={0}
            aria-label={m.qa.criterion(position, total)}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(time)}
            aria-valuetext={`${formatClock(time)} / ${formatClock(duration)}`}
            data-testid="qa-progress"
            data-result={criterion.result}
            className="absolute inset-x-0 bottom-0 flex h-2 cursor-pointer touch-none items-end"
            onPointerDown={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              seek(((event.clientX - rect.left) / rect.width) * duration);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") seek(time + 1);
              if (event.key === "ArrowLeft") seek(time - 1);
            }}
          >
            <div className="h-0.5 w-full bg-line">
              <div
                ref={fillRef}
                className={cn("h-full w-full origin-left rtl:origin-right", resultFill[criterion.result])}
                style={{ transform: "scaleX(0)" }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2">
        <div className="flex items-center gap-1 text-small">
          <Status tone={resultTone[criterion.result]}>{m.qa.result[criterion.result]}</Status>
          <span className="text-muted">{m.qa.criterion(position, total)}</span>
        </div>
        <p data-testid="qa-criterion" className="mt-0.5 font-semibold">
          {criterion.text}
        </p>
        {criterion.reason ? (
          <p data-testid="qa-reason" className={cn("mt-0.5 text-small", resultText[criterion.result])}>
            {criterion.reason}
          </p>
        ) : null}

        <h3 className="mt-2 text-small text-muted">{m.qa.steps}</h3>
        <ol className="mt-0.5 flex flex-col pb-2">
          {criterion.steps.map((step, i) => (
            <li key={`${step.atSec}-${step.label}`}>
              <button
                type="button"
                onClick={() => seek(step.atSec, true)}
                aria-current={i === activeStep ? "step" : undefined}
                data-testid="qa-step"
                className={cn(
                  "flex w-full items-baseline gap-1.5 rounded-base py-0.5 text-start transition-opacity active:opacity-60",
                  i === activeStep ? "text-text" : "text-muted",
                )}
              >
                <span className="w-5 shrink-0 font-mono text-small">{formatClock(step.atSec)}</span>
                <span className={i === activeStep ? "font-semibold" : undefined}>{step.label}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div className="flex shrink-0 items-center gap-1 border-t px-2 pb-[max(16px,env(safe-area-inset-bottom))] pt-1.5">
        <Button
          disabled={!onPrevious}
          onClick={onPrevious}
          aria-label={m.qa.previous}
          data-testid="qa-previous"
          className="px-1.5"
        >
          <ChevronLeft aria-hidden size={20} className="rtl:rotate-180" />
        </Button>
        <Button variant="primary" onClick={toggle} disabled={failed || missing} data-testid="qa-toggle" className="flex-1">
          {playing ? <Pause aria-hidden size={20} /> : <Play aria-hidden size={20} />}
          {playing ? m.qa.pause : m.qa.play}
        </Button>
        <Button
          disabled={!onNext}
          onClick={onNext}
          aria-label={m.qa.next}
          data-testid="qa-next"
          className="px-1.5"
        >
          <ChevronRight aria-hidden size={20} className="rtl:rotate-180" />
        </Button>
        <Button
          onClick={toggleFullscreen}
          disabled={failed || missing}
          aria-label={fullscreen ? m.qa.exitFullscreen : m.qa.fullscreen}
          data-testid="qa-fullscreen"
          className="px-1.5"
        >
          {fullscreen ? <Minimize aria-hidden size={20} /> : <Maximize aria-hidden size={20} />}
        </Button>
      </div>
    </div>
  );
}
