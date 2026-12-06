import { cn } from "@/lib/cn";

/** A quiet placeholder while content loads. No spinners. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-base bg-line", className)} />;
}
