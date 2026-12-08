import Link from "next/link";
import { Status } from "@/components/ui/status";
import { Rows } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import type { RequestSummary } from "@/server/services/requests";
import { STAGE_TONE } from "./stage";

const t = m.requests;

/** The requests a person may see, most recently moved first. */
export function RequestList({ slug, requests, asks }: { slug: string; requests: RequestSummary[]; asks: boolean }) {
  if (requests.length === 0) {
    return (
      <div className="flex flex-col gap-0.5 rounded-base border bg-surface p-2.5" data-testid="requests-empty">
        <p className="font-semibold">{t.emptyTitle}</p>
        <p className="text-muted">{asks ? t.emptyBody : t.emptyReviewer}</p>
      </div>
    );
  }
  return (
    <Rows data-testid="request-list">
      {requests.map((request) => (
        <li key={request.id}>
          <Link href={`/w/${slug}/requests/${request.id}`} className="flex items-center gap-1.5 p-1.5" data-testid="request-row" data-stage={request.stage}>
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="truncate font-semibold">{request.title}</p>
              <p className="truncate text-small text-muted">
                <span className="font-mono">
                  #{request.number} · {request.repo}
                </span>
                {!request.mine && request.requester ? ` · ${t.by(request.requester)}` : null}
              </p>
            </div>
            <Status tone={STAGE_TONE[request.stage]} className="shrink-0 text-small">
              {t.stages[request.stage]}
            </Status>
          </Link>
        </li>
      ))}
    </Rows>
  );
}
