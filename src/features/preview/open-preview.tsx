"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { POLL_MS } from "@/lib/use-polling";

const t = m.preview.open;

type Entry = { state: "open"; url: string } | { state: "starting" } | { state: "gone" };

/**
 * "Waking up preview…" (PROMPT_MVP §6.6). Asks our server for a way in: the
 * server checks the membership, wakes the sandbox if it slept, and answers
 * with a link that works once. Then the browser goes there.
 */
export function OpenPreview({ slug, previewId, backHref }: { slug: string; previewId: string; backHref: string }) {
  const [state, setState] = useState<"waking" | "gone" | "failed">("waking");

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    const tryOnce = async () => {
      attempts += 1;
      const result = await api<{ entry: Entry }>("POST", `/api/w/${slug}/previews/${previewId}/enter`);
      if (cancelled) return;
      if (result.ok && result.entry.state === "open") {
        window.location.replace(result.entry.url);
        return;
      }
      if (result.ok && result.entry.state === "gone") return setState("gone");
      if (!result.ok && result.error !== "network" && result.error !== "server") return setState("failed");
      if (attempts >= 24) return setState("failed");
      timer = window.setTimeout(tryOnce, POLL_MS);
    };
    void tryOnce();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [slug, previewId]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 px-2 text-center" data-testid="open-preview" data-state={state}>
      {state === "waking" ? (
        <>
          <p className="text-muted" role="status">
            {t.waking}
          </p>
          <Skeleton className="h-0.5 w-12" />
        </>
      ) : (
        <>
          <p role="alert">{state === "gone" ? t.gone : t.failed}</p>
          <Link href={backHref} className={buttonClass("secondary")}>
            {t.back}
          </Link>
        </>
      )}
    </main>
  );
}
