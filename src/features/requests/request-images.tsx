"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import type { AttachmentLink } from "@/server/services/attachments";
import type { RequestView } from "@/server/services/requests";
import type { UploadTicket } from "@/server/storage/types";
import { ATTACHMENT_LIMITS, isAttachmentType } from "./attachments";

const t = m.requests.images;

/**
 * The images attached to a request (PROMPT_MVP §6.4). While the sheet is not
 * confirmed, the Requester adds or removes them: the file goes from this
 * browser straight to the storage through a one-time link, never through our
 * server. Afterwards they are shown to whoever may see the request.
 */
export function RequestImages({ view, base, onChanged }: { view: RequestView; base: string; onChanged: (view: RequestView) => void }) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ids = view.attachments.map((item) => item.id).join(",");

  // The links work for a few minutes: asked for when the list changes, not on every refresh of the page's data.
  useEffect(() => {
    if (!ids) return;
    let current = true;
    void api<{ images: AttachmentLink[] }>("GET", `${base}/attachments`).then((result) => {
      if (current && result.ok) setLinks(Object.fromEntries(result.images.map((image) => [image.id, image.url])));
    });
    return () => {
      current = false;
    };
  }, [base, ids]);

  if (view.attachments.length === 0 && !view.can.attach) return null;

  const add = async (file: File) => {
    setError(null);
    if (!isAttachmentType(file.type)) return setError(t.wrongType);
    if (file.size > ATTACHMENT_LIMITS.bytes) return setError(t.tooLarge);
    setWorking(true);
    try {
      const ticket = await api<{ id: string; upload: UploadTicket }>("POST", `${base}/attachments`, { name: file.name, contentType: file.type, size: file.size });
      if (!ticket.ok) return setError(ticket.error === "conflict" ? t.tooMany : t.failed);
      const sent = await fetch(ticket.upload.url, { method: ticket.upload.method, headers: ticket.upload.headers, body: file }).catch(() => null);
      if (!sent?.ok) {
        await api("DELETE", `${base}/attachments/${ticket.id}`);
        return setError(t.failed);
      }
      const kept = await api<{ request: RequestView }>("POST", `${base}/attachments/${ticket.id}`);
      if (!kept.ok) return setError(t.failed);
      onChanged(kept.request);
    } finally {
      setWorking(false);
    }
  };

  const remove = async (id: string) => {
    setError(null);
    setWorking(true);
    try {
      const result = await api<{ request: RequestView }>("DELETE", `${base}/attachments/${id}`);
      if (result.ok) onChanged(result.request);
      else setError(m.team.errors.generic);
    } finally {
      setWorking(false);
    }
  };

  const full = view.attachments.length >= ATTACHMENT_LIMITS.count;

  return (
    <Section title={view.can.attach ? t.title : t.attached}>
      <div className="flex flex-col gap-1.5" data-testid="request-images">
        {view.can.attach ? <p className="text-small text-muted">{t.hint}</p> : null}
        {view.attachments.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {view.attachments.map((image) => (
              <li key={image.id} className="flex w-16 flex-col gap-0.5" data-testid="request-image">
                <div className="relative h-12 w-16 overflow-hidden rounded-base border bg-surface">
                  {links[image.id] ? (
                    <a href={links[image.id]} target="_blank" rel="noreferrer">
                      {/* A short-lived link to a private file: the image optimizer has nothing to do with it. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={links[image.id]} alt={image.name} className="h-full w-full object-cover" />
                    </a>
                  ) : null}
                </div>
                <div className="flex items-center gap-0.5">
                  <span className="min-w-0 flex-1 truncate text-small text-muted">{image.name}</span>
                  {view.can.attach ? (
                    <button type="button" aria-label={t.remove(image.name)} disabled={working} onClick={() => remove(image.id)} className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-muted disabled:opacity-40" data-testid="remove-image">
                      <X aria-hidden size={16} />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {view.can.attach ? (
          <div className="flex flex-wrap items-center gap-1">
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-label={t.add}
              data-testid="image-input"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void add(file);
              }}
            />
            <Button size="sm" disabled={working || full} onClick={() => input.current?.click()} data-testid="add-image">
              <ImagePlus aria-hidden size={16} />
              {working ? t.adding : t.add}
            </Button>
            {full ? <span className="text-small text-muted">{t.tooMany}</span> : null}
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-small text-negative" data-testid="image-error">
            {error}
          </p>
        ) : null}
      </div>
    </Section>
  );
}
