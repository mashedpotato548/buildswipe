"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { m } from "@/i18n";
import { api } from "@/lib/api";

const t = m.settings.demo;

/**
 * "Load demo data" (PROMPT_MVP §6.13), shown to Admins only; the server
 * checks the role again. Loading puts the sample cards, with their real QA
 * recordings, in the workspace's deck.
 */
export function DemoSwitch({ slug, initial }: { slug: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  const set = (next: boolean) =>
    startTransition(async () => {
      const result = await api<{ demo: number | null }>("POST", `/api/w/${slug}/demo`, { on: next });
      setFailed(!result.ok);
      if (result.ok) setOn(result.demo !== null);
    });

  return (
    <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-1.5" data-testid="demo-data" data-on={on}>
      <p className="text-muted">{on ? t.on : t.off}</p>
      {failed ? (
        <p role="alert" className="text-small text-negative">
          {t.failed}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1">
        {on ? (
          <>
            <Button size="sm" disabled={busy} onClick={() => set(true)} data-testid="demo-reload">
              {t.reload}
            </Button>
            <Button size="sm" variant="quiet" disabled={busy} onClick={() => set(false)} data-testid="demo-remove">
              {t.remove}
            </Button>
          </>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => set(true)} data-testid="demo-load">
            {t.load}
          </Button>
        )}
      </div>
    </div>
  );
}
