import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";

/** A reading-width column for the screens that are not the deck. */
export function PageFrame({
  title,
  action,
  children,
  className,
  mono = false,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** For a title that is a name from GitHub (owner/repository). */
  mono?: boolean;
}) {
  return (
    <main className={cn("mx-auto flex w-full max-w-player flex-col gap-3 px-2 pb-6 pt-2", className)}>
      <div className="flex min-h-6 items-center gap-2">
        <h1 className={cn("min-w-0 flex-1 font-semibold", mono ? "break-all font-mono text-title" : "text-display")}>
          {title}
        </h1>
        {action}
      </div>
      {children}
    </main>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-small font-semibold text-muted">{title}</h2>
      {children}
    </section>
  );
}

/** A bordered list: one row per person, invitation or workspace. */
export function Rows({ children, ...props }: { children: ReactNode } & React.HTMLAttributes<HTMLUListElement>) {
  return (
    <ul className="divide-y rounded-base border bg-surface" {...props}>
      {children}
    </ul>
  );
}

export function PageLoading() {
  return (
    <div className="mx-auto flex w-full max-w-player flex-col gap-3 px-2 pt-2">
      <div className="flex h-6 items-center">
        <Skeleton className="h-3 w-1/3" />
      </div>
      <Skeleton className="h-12" />
      <Skeleton className="h-8" />
    </div>
  );
}

/** A centred column for the screens before a workspace exists (home, welcome). */
export function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-card flex-col justify-center gap-3 px-2 py-4">
      {children}
    </main>
  );
}
