import type { ButtonHTMLAttributes, AnchorHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "quiet";
type Size = "md" | "sm";

const base =
  "inline-flex shrink-0 select-none items-center justify-center gap-1 whitespace-nowrap rounded-base text-body font-semibold transition-opacity duration-150 active:opacity-60 disabled:pointer-events-none disabled:opacity-40 aria-disabled:opacity-40";

const variants: Record<Variant, string> = {
  // One primary action per screen: black on light, white on dark.
  primary: "bg-text text-bg",
  secondary: "border bg-surface text-text",
  quiet: "text-muted hover:text-text",
};

const sizes: Record<Size, string> = {
  md: "h-6 px-2.5",
  sm: "h-5 px-2",
};

export function buttonClass(variant: Variant = "secondary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
};

export function Button({ variant = "secondary", size = "md", className, type, ...props }: ButtonProps) {
  return <button type={type ?? "button"} className={buttonClass(variant, size, className)} {...props} />;
}

type LinkButtonProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
};

/** Same look as `Button`, for links that leave the app (preview, GitHub). */
export function LinkButton({ variant = "secondary", size = "md", className, ...props }: LinkButtonProps) {
  return <a className={buttonClass(variant, size, className)} {...props} />;
}
