"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { m } from "@/i18n";
import { cn } from "@/lib/cn";

/**
 * A panel that slides up from the bottom edge, for one short task
 * (a reason, a note, a list). Built on Base UI's Dialog: focus is trapped,
 * Escape and a tap outside close it. Only `transform` and `opacity` animate.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  initialFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  /** What receives focus when the sheet opens. Defaults to the panel itself. */
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const popupRef = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim opacity-40 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          ref={popupRef}
          initialFocus={initialFocus ?? popupRef}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-card flex-col rounded-t-base border-t bg-surface outline-none transition-transform duration-300 ease-out data-ending-style:translate-y-full data-starting-style:translate-y-full sm:bottom-2 sm:rounded-base sm:border sm:data-ending-style:translate-y-[120%] sm:data-starting-style:translate-y-[120%]",
            className,
          )}
        >
          <SheetHeader title={title} description={description} />
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-[calc(20px+env(safe-area-inset-bottom))]">
            {children}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SheetHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex items-start gap-2 px-2.5 pb-2 pt-2.5">
      <div className="min-w-0 flex-1">
        <Dialog.Title className="text-title font-semibold">{title}</Dialog.Title>
        {description ? (
          <Dialog.Description className="text-small text-muted">{description}</Dialog.Description>
        ) : null}
      </div>
      <Dialog.Close
        aria-label={m.sheet.close}
        className="-me-1 -mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-base text-muted transition-opacity hover:text-text active:opacity-60"
      >
        <X aria-hidden size={20} />
      </Dialog.Close>
    </div>
  );
}

/** The same panel, laid flat for the /design page (not a real dialog). */
export function SheetPreview({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full max-w-card flex-col rounded-base border bg-surface">
      <div className="px-2.5 pb-2 pt-2.5">
        <p className="text-title font-semibold">{title}</p>
        {description ? <p className="text-small text-muted">{description}</p> : null}
      </div>
      <div className="px-2.5 pb-2.5">{children}</div>
    </div>
  );
}
