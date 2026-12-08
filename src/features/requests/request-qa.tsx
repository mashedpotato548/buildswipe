"use client";

import { useState, useTransition } from "react";
import { ExternalLink, Play } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/button";
import { Status, type Tone } from "@/components/ui/status";
import type { QaCriterion, QaResult } from "@/features/deck/types";
import { QaPlayer } from "@/features/qa/qa-player";
import { Rows, Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import type { QaMedia } from "@/server/services/qa";
import type { RequestView } from "@/server/services/requests";

const t = m.requests;
const tone: Record<QaResult, Tone> = { passed: "positive", failed: "negative", blocked: "caution" };

/**
 * The filmed tests of a request (PROMPT_MVP §6.7): one verdict per acceptance
 * criterion, the recordings in the player, and "Request a fix" when a test
 * did not pass. The links to the recordings are asked for when the player
 * opens: each works for a few minutes.
 */
export function RequestQa({ view, base, busy, onAction }: { view: RequestView; base: string; busy: boolean; onAction: (action: "fix" | "rerunQa") => void }) {
  const qa = view.qa;
  const [player, setPlayer] = useState<QaCriterion[] | null>(null);
  const [loading, startTransition] = useTransition();
  if (!qa || qa.status === "running") return null;

  const watch = () =>
    startTransition(async () => {
      const result = await api<{ media: QaMedia[] }>("GET", `${base}/qa`);
      const media = result.ok ? result.media : [];
      setPlayer(
        qa.criteria.map((criterion, index) => {
          const files = media.find((item) => item.index === index);
          return {
            id: String(index),
            text: criterion.text,
            result: criterion.result,
            reason: criterion.reason ?? undefined,
            videoUrl: files?.videoUrl ?? "",
            posterUrl: files?.posterUrl ?? "",
            durationSec: criterion.durationSec,
            steps: files ? criterion.steps : [],
          };
        }),
      );
    });

  const score = qa.score;
  const scoreTone: Tone = !score ? "caution" : score.failed > 0 ? "negative" : score.blocked > 0 ? "caution" : "positive";
  const watchable = qa.status === "done" && qa.criteria.some((criterion) => criterion.hasVideo);
  const reason = qa.failure ? ((t.failed.reasons as Record<string, string>)[qa.failure] ?? t.failed.reasons.other) : null;

  return (
    <Section title={t.qa.title}>
      <div className="flex flex-col gap-1.5" data-testid="request-qa" data-status={qa.status}>
        {qa.status === "done" && score ? (
          <>
            <p data-testid="qa-score" data-passed={score.passed} data-total={score.total}>
              <Status tone={scoreTone}>{t.qa.score(score.passed, score.total)}</Status>
            </p>
            <Rows data-testid="qa-results">
              {qa.criteria.map((criterion, index) => (
                <li key={index} className="flex flex-col gap-0.5 p-1.5" data-testid="qa-result" data-result={criterion.result}>
                  <div className="flex items-start gap-1.5">
                    <p className="min-w-0 flex-1">{criterion.text}</p>
                    <Status tone={tone[criterion.result]} className="shrink-0 text-small">
                      {m.qa.result[criterion.result]}
                    </Status>
                  </div>
                  {criterion.reason ? <p className="text-small text-muted">{criterion.reason}</p> : null}
                </li>
              ))}
            </Rows>
          </>
        ) : (
          <>
            <p data-testid="qa-not-run">
              <Status tone="caution">{t.qa.notRun}</Status>
            </p>
            {reason ? <p className="text-muted">{reason}</p> : null}
          </>
        )}
        {qa.recordingsExpired ? <p className="text-muted">{t.qa.expired}</p> : null}
        {view.can.askFix ? <p className="text-muted">{t.qa.fixHint}</p> : null}
        <div className="flex flex-wrap items-center gap-1">
          {view.can.askFix ? (
            <Button variant="primary" disabled={busy} onClick={() => onAction("fix")} data-testid="ask-fix">
              {t.qa.fix}
            </Button>
          ) : null}
          {watchable ? (
            <Button disabled={loading} onClick={watch} data-testid="watch-qa">
              <Play aria-hidden size={16} />
              {t.qa.watch}
            </Button>
          ) : null}
          {view.can.rerunQa ? (
            <Button disabled={busy} onClick={() => onAction("rerunQa")} data-testid="rerun-qa">
              {t.qa.rerun}
            </Button>
          ) : null}
          {view.qaRun?.runUrl ? (
            <LinkButton variant="quiet" size="sm" href={view.qaRun.runUrl} target="_blank" rel="noreferrer">
              {t.qa.viewRun}
              <ExternalLink aria-hidden size={16} />
            </LinkButton>
          ) : null}
        </div>
      </div>
      <QaPlayer
        open={player !== null}
        onOpenChange={(open) => {
          if (!open) setPlayer(null);
        }}
        title={view.title}
        criteria={player ?? []}
      />
    </Section>
  );
}
