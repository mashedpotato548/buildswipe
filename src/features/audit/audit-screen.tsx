"use client";

import { useState, useTransition } from "react";
import { Download } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/button";
import { PageFrame, Rows } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { auditAction, auditActor, auditNotes, auditRequest, type AuditEntry } from "./format";

const t = m.audit;

/** The same clock for everyone who reads the log: UTC, as in the export. */
function when(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/**
 * The audit log (PROMPT_MVP §6.12): who did what, and when. Read-only: there
 * is no route that edits or deletes a line.
 */
export function AuditScreen({ slug, initial, initialNext }: { slug: string; initial: AuditEntry[]; initialNext: string | null }) {
  const [entries, setEntries] = useState(initial);
  const [next, setNext] = useState(initialNext);
  const [busy, startTransition] = useTransition();

  const more = () =>
    startTransition(async () => {
      if (!next) return;
      const result = await api<{ entries: AuditEntry[]; next: string | null }>("GET", `/api/w/${slug}/audit?before=${encodeURIComponent(next)}`);
      if (!result.ok) return;
      setEntries((current) => [...current, ...result.entries.filter((entry) => !current.some((known) => known.id === entry.id))]);
      setNext(result.next);
    });

  return (
    <PageFrame title={t.title}>
      <p className="-mt-2 text-muted">{t.body}</p>
      <div>
        <LinkButton href={`/api/w/${slug}/audit/export`} download size="sm" data-testid="audit-export">
          <Download aria-hidden size={16} />
          {t.export}
        </LinkButton>
      </div>

      {entries.length === 0 ? (
        <p className="text-muted" data-testid="audit-empty">
          {t.empty}
        </p>
      ) : (
        <Rows data-testid="audit-log">
          {entries.map((entry) => {
            const request = auditRequest(entry.detail);
            const notes = auditNotes(entry.detail);
            return (
              <li key={entry.id} className="flex flex-col gap-0.5 p-1.5" data-testid="audit-entry" data-action={entry.action}>
                <p>
                  <span className="font-semibold">{auditAction(entry.action)}</span>
                  {request ? <span className="text-muted"> · {request}</span> : null}
                </p>
                {notes.length > 0 ? <p className="break-words text-small text-muted">{notes.join(" · ")}</p> : null}
                <p className="text-small text-muted">
                  <span data-testid="audit-actor">{auditActor(entry)}</span> · <time dateTime={entry.at}>{when(entry.at)}</time>
                </p>
              </li>
            );
          })}
        </Rows>
      )}

      {next ? (
        <div>
          <Button size="sm" disabled={busy} onClick={more} data-testid="audit-more">
            {t.more}
          </Button>
        </div>
      ) : null}
    </PageFrame>
  );
}
