import { ChevronRight, Play } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { Dot, Dotted } from "@/components/ui/dot";
import { Status, type Tone } from "@/components/ui/status";
import { m } from "@/i18n";
import { cn } from "@/lib/cn";
import { formatAge } from "./format";
import { summarizeQa } from "./merge-rules";
import type { ChecksState, DeckCard, QaResult, RiskLevel } from "./types";

const riskTone: Record<RiskLevel, Tone> = { low: "positive", medium: "caution", high: "negative" };
const checksTone: Record<ChecksState, Tone> = {
  passing: "positive",
  failing: "negative",
  pending: "neutral",
  none: "neutral",
};
const qaTone: Record<QaResult, Tone> = { passed: "positive", failed: "negative", blocked: "caution" };

/**
 * What a Validator reads on a card (PROMPT_MVP §6.9). Seven things at most
 * without unfolding: title, who/where/when, what changes, QA, risk, checks and
 * size, and the two ways out (preview, GitHub).
 *
 * This component is static: no gesture logic. `interactive={false}` renders
 * the same face with its controls switched off (card underneath, /design).
 */
export function CardFace({
  card,
  now,
  interactive = true,
  onOpenQa,
  onShowFiles,
}: {
  card: DeckCard;
  now: number;
  interactive?: boolean;
  onOpenQa?: () => void;
  onShowFiles?: () => void;
}) {
  const qa = summarizeQa(card.qa);
  const tabIndex = interactive ? undefined : -1;

  return (
    <article
      aria-labelledby={interactive ? `card-title-${card.id}` : undefined}
      className="flex h-full min-h-0 flex-col gap-2 p-2.5"
    >
      <header className="flex flex-col gap-0.5">
        <h2
          id={interactive ? `card-title-${card.id}` : undefined}
          className="line-clamp-2 text-title font-semibold"
        >
          {card.title}
        </h2>
        <p className="truncate text-small text-muted">
          {card.demo ? (
            <>
              <span className="font-semibold text-text" data-testid="card-sample">
                {m.card.sample}
              </span>
              <Dot />
            </>
          ) : null}
          {card.requester}
          <Dot />
          <span className="font-mono">{card.repo}</span>
          <Dot />
          {formatAge(card.sentAt, now)}
        </p>
      </header>

      <section className="flex min-h-0 flex-1 flex-col gap-0.5">
        <h3 className="shrink-0 text-small text-muted">{m.card.whatChanges}</h3>
        {/*
          Wrapping column: on a very short screen, a bullet that does not fit
          moves to a second column that is clipped away. A line is never cut
          in half.
        */}
        <ul className="flex min-h-0 flex-1 flex-col flex-wrap content-start gap-x-4 gap-y-0.5 overflow-hidden">
          {card.changes.slice(0, 3).map((change) => (
            <li key={change} className="flex w-full gap-1">
              <span aria-hidden className="text-muted">
                –
              </span>
              <span className="line-clamp-2 short:line-clamp-1">{change}</span>
            </li>
          ))}
        </ul>
      </section>

      <dl className="flex flex-col border-t">
        <Row label={m.card.qa}>
          {qa.overall === null ? (
            <span className="text-muted">{m.card.qaNone}</span>
          ) : (
            <button
              type="button"
              tabIndex={tabIndex}
              onClick={onOpenQa}
              aria-label={`${m.card.qaOpen}, ${m.card.qaScore(qa.passed, qa.total)}`}
              data-testid="open-qa"
              className="-my-1 inline-flex h-5 items-center gap-1 rounded-base transition-opacity active:opacity-60"
            >
              <Status tone={qaTone[qa.overall]}>{m.card.qaScore(qa.passed, qa.total)}</Status>
              <Play aria-hidden size={16} className="text-muted" />
            </button>
          )}
        </Row>
        <Row label={m.card.risk}>
          <div className="flex min-w-0 flex-col">
            <Status tone={riskTone[card.risk.level]}>{m.card.riskLevel[card.risk.level]}</Status>
            {card.risk.reasons.length > 0 ? (
              <p className="line-clamp-2 text-small text-muted short:line-clamp-1">
                <Dotted items={card.risk.reasons} />
              </p>
            ) : null}
          </div>
        </Row>
        <Row label={m.card.checks}>
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            <Status tone={card.hasConflict || card.headMoved ? "negative" : checksTone[card.checks]}>
              {card.hasConflict ? m.card.conflict : card.headMoved ? m.card.branchMoved : m.card.checksState[card.checks]}
            </Status>
            <button
              type="button"
              tabIndex={tabIndex}
              onClick={onShowFiles}
              aria-label={m.card.showFiles}
              data-testid="show-files"
              className="-my-1 inline-flex h-5 items-center gap-0.5 rounded-base font-mono text-small text-muted transition-opacity active:opacity-60"
            >
              <span>{m.card.files(card.files.length)}</span>
              <span className="text-text">+{card.additions}</span>
              <span className="text-text">−{card.deletions}</span>
              <ChevronRight aria-hidden size={16} className="rtl:rotate-180" />
            </button>
          </div>
        </Row>
      </dl>

      <footer className="grid grid-cols-2 gap-1">
        {/* Without a preview to open, the request itself is the way in (a stopped preview restarts there). */}
        <LinkButton
          size="sm"
          href={card.previewUrl ?? card.requestUrl ?? "#"}
          target="_blank"
          rel="noreferrer"
          tabIndex={tabIndex}
          draggable={false}
          data-testid="card-preview"
        >
          {card.previewUrl || !card.requestUrl ? m.card.openPreview : m.card.openRequest}
        </LinkButton>
        <LinkButton
          size="sm"
          href={card.githubUrl}
          target="_blank"
          rel="noreferrer"
          tabIndex={tabIndex}
          draggable={false}
        >
          {m.card.viewOnGitHub}
        </LinkButton>
      </footer>
    </article>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-baseline gap-2 border-b py-1.5 last:border-b-0 short:py-1")}>
      <dt className="w-8 shrink-0 text-small text-muted">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}
