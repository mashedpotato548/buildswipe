import type { ReactNode } from "react";
import { CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export type Tone = "positive" | "negative" | "caution" | "neutral";

const toneClass: Record<Tone, string> = {
  positive: "text-positive",
  negative: "text-negative",
  caution: "text-caution",
  neutral: "text-muted",
};

const toneIcon: Record<Tone, LucideIcon> = {
  positive: CircleCheck,
  negative: CircleX,
  caution: TriangleAlert,
  neutral: CircleDashed,
};

/**
 * A word that carries a meaning, with its icon. Colour is never the only
 * signal (the icon and the word say it too) and is never used as a fill.
 */
export function Status({
  tone,
  children,
  icon,
  className,
}: {
  tone: Tone;
  children: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  const Icon = icon ?? toneIcon[tone];
  return (
    <span className={cn("inline-flex items-center gap-0.5 font-semibold", toneClass[tone], className)}>
      <Icon aria-hidden size={16} className="shrink-0" />
      <span>{children}</span>
    </span>
  );
}

export function toneTextClass(tone: Tone): string {
  return toneClass[tone];
}
