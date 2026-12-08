import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

const control =
  "h-6 rounded-base border bg-surface px-1.5 text-body text-text placeholder:text-muted disabled:opacity-40";

/** A labelled form control. The label is always visible: no placeholder-only fields. */
export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-col gap-0.5", className)}>
      <span className="text-small font-semibold">{label}</span>
      {children}
      {error ? (
        <span role="alert" className="text-small text-negative">
          {error}
        </span>
      ) : hint ? (
        <span className="text-small text-muted">{hint}</span>
      ) : null}
    </label>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, "w-full", className)} {...props} />;
}

/** `fit` sizes the control to its content (in a row); otherwise it fills the width (in a form). */
export function Select({ className, fit = false, ...props }: ComponentProps<"select"> & { fit?: boolean }) {
  return <select className={cn(control, "pe-1", fit ? "shrink-0" : "w-full", className)} {...props} />;
}

/** Several short lines (one command per line). Grows with its rows, never scrolls sideways. */
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(control, "h-auto w-full resize-y py-1", className)} {...props} />;
}
