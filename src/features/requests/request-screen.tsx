"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { Button, buttonClass, LinkButton } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Status, type Tone } from "@/components/ui/status";
import { PreviewSteps } from "@/features/preview/preview-steps";
import { PageFrame, Rows, Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api, type ApiResult } from "@/lib/api";
import { POLL_MS, usePolling } from "@/lib/use-polling";
import type { RequestView } from "@/server/services/requests";
import { isBusy } from "./machine";
import { RequestImages } from "./request-images";
import { RequestQa } from "./request-qa";
import { SPEC_LIMITS, type Spec } from "./spec";
import { STAGE_TONE } from "./stage";

const t = m.requests;

type Draft = { title: string; goal: string; criteria: string; outOfScope: string };
type Result = ApiResult<{ request: RequestView }>;
type StepState = "done" | "running" | "waiting" | "failed";

const lines = (value: string) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

const toDraft = (spec: Spec | null): Draft => ({
  title: spec?.title ?? "",
  goal: spec?.goal ?? "",
  criteria: (spec?.criteria ?? []).join("\n"),
  outOfScope: (spec?.outOfScope ?? []).join("\n"),
});

const fromDraft = (draft: Draft): Spec => ({
  title: draft.title.trim(),
  goal: draft.goal.trim(),
  criteria: lines(draft.criteria),
  outOfScope: lines(draft.outOfScope),
});

const sameDraft = (a: Draft, b: Draft) => JSON.stringify(fromDraft(a)) === JSON.stringify(fromDraft(b));

const stepTone: Record<StepState, Tone> = { done: "positive", running: "caution", waiting: "neutral", failed: "negative" };

const PREVIEW_FAILURES: readonly string[] = ["previewFailed", "previewLimit"];

/** Where the work is, as three lines a person who does not code can follow. */
function progress(view: RequestView): { key: keyof typeof t.track.steps; state: StepState }[] {
  const { status, failure } = view;
  const failedAtPreview = status === "failed" && failure !== null && PREVIEW_FAILURES.includes(failure);
  const built = status !== "building" && !(status === "failed" && !failedAtPreview);
  const shown = status === "ready_for_requester" || status === "awaiting_validator" || status === "merged";
  const steps: { key: keyof typeof t.track.steps; state: StepState }[] = [
    { key: "building", state: status === "building" ? "running" : built ? "done" : "failed" },
  ];
  if (view.previewAvailable || view.preview || failedAtPreview) {
    steps.push({ key: "preview", state: status === "preview_starting" ? "running" : failedAtPreview ? "failed" : shown || status === "qa_running" ? "done" : "waiting" });
  }
  if (view.qaAvailable || view.qa || status === "qa_running") {
    steps.push({ key: "testing", state: status === "qa_running" ? "running" : shown ? "done" : "waiting" });
  }
  steps.push({ key: "ready", state: shown ? "done" : "waiting" });
  return steps;
}

/**
 * One request, from the sheet to "Send to CTO" (PROMPT_MVP §4 and §6.4 to
 * §6.6). The server decides what this person may do (`view.can`); the screen
 * shows the one thing to do next and keeps asking while an agent works.
 */
export function RequestScreen({ slug, initial }: { slug: string; initial: RequestView }) {
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState<Draft>(toDraft(initial.spec));
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [change, setChange] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(false);
  const [busy, startTransition] = useTransition();
  const base = `/api/w/${slug}/requests/${view.id}`;

  const saved = toDraft(view.spec);
  const dirty = view.can.edit && !sameDraft(draft, saved);
  const spec = fromDraft(draft);
  const complete = spec.title.length > 0 && spec.goal.length > 0 && spec.criteria.length > 0;
  const working = isBusy(view.status);
  const previewStarting = view.preview?.status === "starting";

  const sentence = (code: string) => (t.errors as Record<string, string>)[code] ?? (m.team.errors as Record<string, string>)[code] ?? m.team.errors.generic;

  usePolling(
    async () => {
      const result = await api<{ request: RequestView }>("GET", base);
      if (result.ok) setView(result.request);
    },
    POLL_MS,
    // While an agent works, and while the CTO has it: their decision shows up here without a reload.
    working || previewStarting || view.status === "awaiting_validator",
  );

  /** Runs one action. `adopt`: the sheet on screen follows what the server wrote. */
  const run = (action: () => Promise<Result>, adopt = false) =>
    startTransition(async () => {
      setSavedNote(false);
      const result = await action();
      if (result.ok) {
        setError(null);
        setView(result.request);
        if (adopt) setDraft(toDraft(result.request.spec));
        return;
      }
      setError(sentence(result.error));
      // Someone or something else moved the request: show where it is now.
      const fresh = await api<{ request: RequestView }>("GET", base);
      if (fresh.ok) setView(fresh.request);
    });

  const post = (body: Record<string, unknown>) => api<{ request: RequestView }>("POST", base, body);
  const saveSheet = () => api<{ request: RequestView }>("PUT", base, { spec });

  const save = () =>
    run(async () => {
      const result = await saveSheet();
      if (result.ok) setSavedNote(true);
      return result;
    }, true);
  const confirm = () =>
    run(async () => {
      if (dirty) {
        const result = await saveSheet();
        if (!result.ok) return result;
      }
      return post({ action: "confirm" });
    }, true);
  const answer = () =>
    run(
      () =>
        post({
          action: "answers",
          answers: view.questions.map((question) => ({ question, answer: (answers[question] ?? "").trim() })).filter((item) => item.answer.length > 0),
        }),
      true,
    );
  const sendChange = () =>
    run(async () => {
      const result = await post({ action: "change", text: change ?? "" });
      if (result.ok) setChange(null);
      return result;
    });

  const reviewable = view.status === "ready_for_requester" || view.status === "awaiting_validator";
  const decided = view.status === "merged" || view.status === "rejected" || view.status === "changes_requested";
  const tracked = view.branch !== null && !reviewable && !decided && view.status !== "spec_ready";
  const decision = view.decision;
  const asked = view.feedback.findLast((item) => item.kind === "validator");
  const answered = view.questions.some((question) => (answers[question] ?? "").trim().length > 0);

  return (
    <PageFrame title={view.title}>
      <Link href={`/w/${slug}/requests`} className="-mt-2 inline-flex items-center gap-0.5 self-start text-small text-muted">
        <ChevronLeft aria-hidden size={16} className="rtl:rotate-180" />
        {t.back}
      </Link>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5" data-testid="request-stage" data-status={view.status} data-stage={view.stage}>
        <Status tone={STAGE_TONE[view.stage]}>{t.stages[view.stage]}</Status>
        <p className="min-w-0 truncate text-small text-muted">
          <span className="font-mono">
            #{view.number} · {view.repo}
          </span>
          {!view.mine && view.requester ? ` · ${t.by(view.requester)}` : null}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-negative" data-testid="request-error">
          {error}
        </p>
      ) : null}

      {decision ? (
        <Section title={t.decision.title}>
          <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2" data-testid="request-decision" data-kind={decision.kind} data-on={decision.on}>
            <p className="font-semibold">
              {decision.kind === "merged"
                ? decision.on === "github"
                  ? t.decision.mergedOnGithub
                  : decision.by
                    ? t.decision.mergedBy(decision.by)
                    : t.decision.merged
                : decision.on === "github"
                  ? t.decision.closedOnGithub
                  : decision.by
                    ? t.decision.rejectedBy(decision.by)
                    : t.decision.rejected}
            </p>
            {decision.reason ? (
              <p data-testid="decision-reason">
                <span className="text-small font-semibold text-muted">{t.decision.reason}</span>
                <span className="block">{m.reject.reasons[decision.reason]}</span>
              </p>
            ) : null}
            {decision.note ? (
              <p data-testid="decision-note">
                <span className="text-small font-semibold text-muted">{t.decision.note}</span>
                <span className="block whitespace-pre-line">{decision.note}</span>
              </p>
            ) : null}
            <p className="text-muted">{decision.kind === "merged" ? t.decision.mergedBody : t.decision.rejectedBody}</p>
          </div>
        </Section>
      ) : null}

      {view.status === "changes_requested" ? (
        <Section title={t.changesAsked.title}>
          <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2" data-testid="request-changes-asked">
            <p className="text-muted">{view.can.startChanges ? t.changesAsked.body : t.changesAsked.waiting}</p>
            {asked ? <p className="whitespace-pre-line">{asked.text}</p> : null}
            {view.can.startChanges ? (
              <div>
                <Button variant="primary" disabled={busy} onClick={() => run(() => post({ action: "startChanges" }))} data-testid="start-changes">
                  {t.changesAsked.start}
                </Button>
              </div>
            ) : null}
          </div>
        </Section>
      ) : null}

      {view.status === "failed" ? (
        <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2" data-testid="request-failure" data-failure={view.failure ?? "other"}>
          <p>{(t.failed.reasons as Record<string, string>)[view.failure ?? "other"] ?? t.failed.reasons.other}</p>
          {view.failureDetail.length > 0 ? (
            <div className="flex flex-col gap-0.5">
              <p className="text-small font-semibold text-muted">{t.failed.files}</p>
              <ul className="font-mono text-small" data-testid="failure-files">
                {view.failureDetail.map((file) => (
                  <li key={file} className="break-all">
                    {file}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-1">
            {view.can.retry ? (
              <Button variant="primary" disabled={busy} onClick={() => run(() => post({ action: "retry" }))} data-testid="retry-request">
                {t.failed.retry}
              </Button>
            ) : null}
            {view.failure === "claudeMissing" && view.mine ? (
              <Link href={`/w/${slug}/claude`} className={buttonClass("secondary")} data-testid="request-connect-claude">
                {t.create.connectClaude}
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      {view.status === "spec_ready" && view.can.edit ? (
        <>
          {view.questions.length > 0 ? (
            <Section title={t.sheet.questionsTitle}>
              <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2" data-testid="request-questions">
                <p className="text-muted">{t.sheet.questionsBody}</p>
                {view.questions.map((question) => (
                  <Field key={question} label={question}>
                    <Input
                      aria-label={`${question} ${t.sheet.answerLabel}`}
                      maxLength={SPEC_LIMITS.answer}
                      value={answers[question] ?? ""}
                      onChange={(event) => setAnswers({ ...answers, [question]: event.target.value })}
                      data-testid="question-answer"
                    />
                  </Field>
                ))}
                <div>
                  <Button disabled={busy || !answered} onClick={answer} data-testid="send-answers">
                    {t.sheet.answer}
                  </Button>
                </div>
              </div>
            </Section>
          ) : null}

          <Section title={t.sheet.title}>
            <form
              className="flex flex-col gap-2"
              data-testid="sheet-form"
              data-source={view.specSource ?? "none"}
              onSubmit={(event) => {
                event.preventDefault();
                confirm();
              }}
            >
              <p className="text-muted">{view.specSource === "manual" ? t.sheet.manual : t.sheet.intro}</p>
              <Field label={t.sheet.titleLabel}>
                <Input required maxLength={SPEC_LIMITS.title} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} data-testid="sheet-title" />
              </Field>
              <Field label={t.sheet.goalLabel}>
                <Textarea rows={3} required maxLength={SPEC_LIMITS.goal} value={draft.goal} onChange={(event) => setDraft({ ...draft, goal: event.target.value })} data-testid="sheet-goal" />
              </Field>
              <Field label={t.sheet.criteriaLabel} hint={t.sheet.criteriaHint}>
                <Textarea rows={5} required value={draft.criteria} onChange={(event) => setDraft({ ...draft, criteria: event.target.value })} data-testid="sheet-criteria" />
              </Field>
              <Field label={t.sheet.outLabel} hint={t.sheet.outHint}>
                <Textarea rows={3} value={draft.outOfScope} onChange={(event) => setDraft({ ...draft, outOfScope: event.target.value })} data-testid="sheet-out" />
              </Field>
              {/* Before the button that starts the work: once confirmed, the images can no longer change. */}
              {view.can.attach ? <RequestImages view={view} base={base} onChanged={setView} /> : null}
              {complete ? null : <p className="text-small text-muted">{t.sheet.incomplete}</p>}
              <div className="flex flex-wrap items-center gap-1">
                <Button type="submit" variant="primary" disabled={busy || !complete} data-testid="confirm-request">
                  {t.sheet.confirm}
                </Button>
                <Button disabled={busy || !dirty || !complete} onClick={save} data-testid="save-sheet">
                  {t.sheet.save}
                </Button>
                {savedNote ? (
                  <span className="text-small text-muted" role="status">
                    {t.sheet.saved}
                  </span>
                ) : null}
              </div>
            </form>
          </Section>
        </>
      ) : null}

      {tracked ? (
        <Section title={t.track.title}>
          <Rows data-testid="request-progress">
            {progress(view).map((step) => (
              <li key={step.key} className="flex items-center gap-1.5 p-1.5" data-testid={`progress-${step.key}`} data-state={step.state}>
                <p className="min-w-0 flex-1">{t.track.steps[step.key]}</p>
                <Status tone={stepTone[step.state]} className="shrink-0 text-small">
                  {t.track.stepStates[step.state]}
                </Status>
              </li>
            ))}
          </Rows>
          {working ? <p className="text-muted">{t.track.wait}</p> : null}
        </Section>
      ) : null}

      {reviewable ? (
        <Section title={t.ready.title}>
          <div className="flex flex-col gap-1.5" data-testid="request-ready">
            <p className="whitespace-pre-line" data-testid="request-summary">
              {view.report?.summary ?? t.ready.noSummary}
            </p>
            {view.status === "awaiting_validator" ? (
              <p className="text-muted" role="status" data-testid="request-sent">
                {t.ready.sent}
              </p>
            ) : null}
            {view.previewAvailable || view.preview ? null : <p className="text-muted">{t.ready.noPreview}</p>}
            {previewStarting ? (
              <p className="text-muted" role="status">
                {t.ready.previewStarting}
              </p>
            ) : null}
            {view.can.restartPreview ? <p className="text-muted">{t.ready.previewStopped}</p> : null}
            <div className="flex flex-wrap items-center gap-1">
              {view.can.send ? (
                <Button variant={view.can.askFix ? "secondary" : "primary"} disabled={busy} onClick={() => run(() => post({ action: "send" }))} data-testid="send-request">
                  {t.ready.send}
                </Button>
              ) : null}
              {view.can.openPreview && view.preview ? (
                <LinkButton href={`/w/${slug}/previews/${view.preview.id}`} target="_blank" rel="noreferrer" data-testid="open-request-preview">
                  {t.ready.openPreview}
                  <ExternalLink aria-hidden size={16} />
                </LinkButton>
              ) : null}
              {view.can.restartPreview ? (
                <Button disabled={busy} onClick={() => run(() => post({ action: "restartPreview" }))} data-testid="restart-request-preview">
                  {t.ready.restartPreview}
                </Button>
              ) : null}
              {view.can.askChange && change === null ? (
                <Button disabled={busy} onClick={() => setChange("")} data-testid="ask-change">
                  {t.ready.change}
                </Button>
              ) : null}
            </div>
            {view.can.askChange && change !== null ? (
              <form
                className="flex flex-col gap-1.5 rounded-base border bg-surface p-2"
                data-testid="change-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  sendChange();
                }}
              >
                <Field label={t.ready.changeLabel} hint={t.ready.changeHint}>
                  <Textarea rows={4} required minLength={3} maxLength={SPEC_LIMITS.feedback} value={change} onChange={(event) => setChange(event.target.value)} data-testid="change-text" />
                </Field>
                <div className="flex flex-wrap items-center gap-1">
                  <Button type="submit" disabled={busy || change.trim().length < 3} data-testid="send-change">
                    {t.ready.changeSubmit}
                  </Button>
                  <Button variant="quiet" size="sm" onClick={() => setChange(null)}>
                    {t.ready.cancel}
                  </Button>
                </div>
              </form>
            ) : null}
          </div>
        </Section>
      ) : null}

      {reviewable ? <RequestQa view={view} base={base} busy={busy} onAction={(action) => run(() => post({ action }))} /> : null}

      {view.feedback.length > 0 ? (
        <Section title={t.ready.history}>
          <Rows data-testid="request-feedback">
            {view.feedback.map((item) => (
              <li key={`${item.round}-${item.at}`} className="whitespace-pre-line p-1.5" data-kind={item.kind}>
                {item.kind === "qa" ? <span className="block text-small text-muted">{t.qa.fromTests}</span> : null}
                {item.kind === "validator" ? <span className="block text-small text-muted">{t.changesAsked.fromValidator}</span> : null}
                {item.text}
              </li>
            ))}
          </Rows>
        </Section>
      ) : null}

      {view.status === "spec_ready" && view.can.edit ? null : <SheetView spec={view.spec} />}

      <Section title={t.sheet.yourWords}>
        <p className="whitespace-pre-line rounded-base border bg-surface p-1.5 text-muted" data-testid="request-words">
          {view.text}
        </p>
      </Section>

      {view.can.attach ? null : <RequestImages view={view} base={base} onChanged={setView} />}

      {view.can.seeLogs && (view.report || view.pull || view.run?.runUrl) ? (
        <Section title={t.ready.details}>
          <div className="flex flex-col gap-1.5" data-testid="request-technical">
            {view.report ? (
              <>
                <p className="whitespace-pre-line">{view.report.technicalDetails}</p>
                <p className="text-small font-semibold text-muted">{t.ready.howToTest}</p>
                <p className="whitespace-pre-line">{view.report.howToTest}</p>
                <p className="text-small font-semibold text-muted">{t.ready.watchOutFor}</p>
                <p className="whitespace-pre-line">{view.report.watchOutFor}</p>
              </>
            ) : null}
            <div className="flex flex-wrap items-center gap-1">
              {view.pull ? (
                <LinkButton size="sm" href={view.pull.url} target="_blank" rel="noreferrer" data-testid="request-pull">
                  {t.track.pull} #{view.pull.number}
                  <ExternalLink aria-hidden size={16} />
                </LinkButton>
              ) : null}
              {view.run?.runUrl ? (
                <LinkButton variant="quiet" size="sm" href={view.run.runUrl} target="_blank" rel="noreferrer">
                  {t.track.viewRun}
                  <ExternalLink aria-hidden size={16} />
                </LinkButton>
              ) : null}
            </div>
          </div>
        </Section>
      ) : null}

      {view.can.seeLogs && view.preview ? (
        <Section title={t.logs.title}>
          <div data-testid="request-logs">
            <PreviewSteps preview={view.preview} />
          </div>
        </Section>
      ) : null}
    </PageFrame>
  );
}

function SheetView({ spec }: { spec: Spec | null }) {
  if (!spec) return null;
  return (
    <Section title={t.sheet.title}>
      <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2" data-testid="sheet-view">
        <p>{spec.goal}</p>
        <div className="flex flex-col gap-0.5">
          <p className="text-small font-semibold text-muted">{t.sheet.criteriaLabel}</p>
          <ul className="list-disc ps-2.5">
            {spec.criteria.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        {spec.outOfScope.length > 0 ? (
          <div className="flex flex-col gap-0.5">
            <p className="text-small font-semibold text-muted">{t.sheet.outLabel}</p>
            <ul className="list-disc ps-2.5">
              {spec.outOfScope.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Section>
  );
}
