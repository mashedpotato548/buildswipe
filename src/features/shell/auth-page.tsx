import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Status } from "@/components/ui/status";
import { m } from "@/i18n";
import { authMode } from "@/server/env";

/** Frame of the sign-in and sign-up pages. Without sign-in keys it says so instead of breaking. */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-card flex-col items-center justify-center gap-2 px-2 py-4">
      <Link href="/" className="text-title font-semibold">
        {m.app.name}
      </Link>
      {authMode() === "clerk" ? (
        <Suspense fallback={<Skeleton className="h-12 w-full" />}>{children}</Suspense>
      ) : (
        <div className="flex flex-col items-center gap-0.5 text-center" data-testid="not-configured">
          <Status tone="caution">{m.home.notConfigured.title}</Status>
          <p className="text-muted">{m.home.notConfigured.body}</p>
        </div>
      )}
    </main>
  );
}
