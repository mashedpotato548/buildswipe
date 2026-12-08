"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { Button, buttonClass, LinkButton } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Status, type Tone } from "@/components/ui/status";
import { PageFrame, Rows, Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { POLL_MS, usePolling } from "@/lib/use-polling";
import type { PreviewPageData } from "@/server/services/preview-page";
import { ENV_SOURCES, GENERATORS, RUNTIMES, SERVICES, type PreviewConfig } from "./config";
import { BLANK_CONFIG, fromDraft, sameDraft, toDraft, type ConfigDraft, type EnvDraft } from "./draft";
import type { StepView } from "./phases";

const t = m.preview;

const stepTone: Record<StepView["state"], Tone> = {
  done: "positive",
  running: "caution",
  failed: "negative",
  waiting: "neutral",
  skipped: "neutral",
};

const previewTone = { starting: "caution", ready: "positive", failed: "negative", stopped: "neutral" } as const satisfies Record<string, Tone>;

const mono = { className: "font-mono", autoCapitalize: "off", autoComplete: "off", autoCorrect: "off", spellCheck: false } as const;

/**
 * Preview setup of one repository (PROMPT_MVP §6.3): the agent proposes, the
 * CTO reviews and types the missing test values, then tests. The warning at
 * the top is part of the page, not a banner that can be closed.
 */
export function PreviewScreen({ slug, initial }: { slug: string; initial: PreviewPageData }) {
  const [page, setPage] = useState(initial);
  const [draft, setDraft] = useState<ConfigDraft | null>(initial.setup.config ? toDraft(initial.setup.config) : null);
  const [savedDraft, setSavedDraft] = useState<ConfigDraft | null>(draft);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(false);
  const [busy, startTransition] = useTransition();
  const base = `/api/w/${slug}/repos/${page.repo.id}/preview`;

  const { setup, job, preview } = page;
  const dirty = draft !== null && (savedDraft === null || !sameDraft(draft, savedDraft));
  const analysing = job?.status === "running";
  const starting = preview?.status === "starting";

  const sentence = (code: string) =>
    (t.errors as Record<string, string>)[code] ?? (m.team.errors as Record<string, string>)[code] ?? m.team.errors.generic;

  /** Takes what the server says; the form follows only when the agent brought a new configuration. */
  const accept = (next: PreviewPageData, adopt: boolean) => {
    setPage(next);
    if (adopt && next.setup.config) {
      const fresh = toDraft(next.setup.config);
      setDraft(fresh);
      setSavedDraft(fresh);
    }
  };

  usePolling(
    async () => {
      const result = await api<{ page: PreviewPageData }>("GET", base);
      if (!result.ok) return;
      // The agent just answered: show its proposal, unless the CTO is typing over an older one.
      const agentAnswered = analysing && result.page.job?.status === "done";
      accept(result.page, agentAnswered && !dirty);
    },
    POLL_MS,
    analysing || starting,
  );

  const refresh = async (adopt: boolean) => {
    const result = await api<{ page: PreviewPageData }>("GET", base);
    if (result.ok) accept(result.page, adopt);
  };

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>, adopt = false) =>
    startTransition(async () => {
      setSavedNote(false);
      const result = await action();
      if (result.ok) setError(null);
      else setError(sentence(result.error));
      await refresh(adopt && result.ok);
    });

  const saveConfig = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!draft) return { ok: false, error: "invalid" };
    const result = await api("PUT", base, { config: fromDraft(draft) });
    if (result.ok) setSavedDraft(draft);
    return result;
  };

  const analyse = (fix: boolean) => run(() => api("POST", `${base}/analyze`, { fix }));
  const save = () =>
    run(async () => {
      const result = await saveConfig();
      if (result.ok) setSavedNote(true);
      return result;
    });
  const test = () =>
    run(async () => {
      if (dirty) {
        const saved = await saveConfig();
        if (!saved.ok) return saved;
      }
      return api("POST", `${base}/test`);
    });
  const stop = () => run(() => api("DELETE", `${base}/test`));
  const writeByHand = () => {
    setDraft(toDraft(BLANK_CONFIG));
    setSavedDraft(null);
  };

  const supported = draft?.supported !== false;
  const canTest = draft !== null && supported && page.sandboxAvailable && !starting && !analysing;
  const missing = dirty ? [] : setup.missing;
  // One primary action: the next thing to do.
  const primary: "analyse" | "test" | "fix" | "open" | null =
    analysing || starting
      ? null
      : draft === null
        ? "analyse"
        : preview?.status === "ready" && !dirty && setup.tested?.healthy
          ? "open"
          : preview?.status === "failed" && !dirty
            ? "fix"
            : canTest
              ? "test"
              : null;

  return (
    <PageFrame title={t.title}>
      <Link href={`/w/${slug}/repos/${page.repo.id}`} className="-mt-2 inline-flex items-center gap-0.5 self-start text-small text-muted">
        <ChevronLeft aria-hidden size={16} />
        <span className="font-mono">{page.repo.fullName}</span>
      </Link>

      <p className="rounded-base border p-1.5" data-testid="preview-warning">
        <Status tone="caution">{t.warning}</Status>
      </p>
      <p className="text-muted">{t.intro}</p>
      {page.sandboxAvailable ? null : (
        <p className="text-muted" data-testid="sandbox-unavailable">
          {t.notAvailable}
        </p>
      )}
      {error ? (
        <p role="alert" className="text-negative" data-testid="preview-error">
          {error}
        </p>
      ) : null}

      <Section title={t.agent.title}>
        <div className="flex flex-col gap-1.5" data-testid="preview-agent" data-job={job?.status ?? "none"}>
          {analysing ? <Status tone="caution">{t.agent.running}</Status> : null}
          {job?.status === "failed" && job.failure ? (
            <>
              <Status tone="negative">{t.agent.failures[job.failure]}</Status>
              {job.failure === "claudeMissing" ? (
                <div>
                  <Link href={`/w/${slug}/claude/${page.repo.id}`} className={buttonClass("secondary", "sm")} data-testid="preview-connect-claude">
                    {t.agent.connectClaude}
                  </Link>
                </div>
              ) : null}
            </>
          ) : null}
          {draft && !analysing && job?.status !== "failed" ? (
            <p className="text-muted" data-testid="config-source" data-source={setup.source ?? "none"}>
              {setup.source === "agent" && !dirty ? t.agent.proposed : t.agent.manual}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant={primary === "analyse" ? "primary" : "secondary"}
              size={draft ? "sm" : "md"}
              disabled={busy || analysing}
              onClick={() => analyse(false)}
              data-testid="analyse"
            >
              {draft ? t.agent.again : t.agent.start}
            </Button>
            {draft === null && !analysing ? (
              <Button variant="quiet" size="sm" onClick={writeByHand} data-testid="write-by-hand">
                {t.agent.byHand}
              </Button>
            ) : null}
            {job?.runUrl && job.status !== "done" ? (
              <LinkButton variant="quiet" size="sm" href={job.runUrl} target="_blank" rel="noreferrer">
                {t.agent.viewRun}
                <ExternalLink aria-hidden size={16} />
              </LinkButton>
            ) : null}
          </div>
        </div>

        {draft && !supported ? (
          <div className="flex flex-col gap-1 rounded-base border bg-surface p-2" data-testid="preview-unsupported">
            <Status tone="negative">{t.unsupported.title}</Status>
            <p>{draft.unsupportedReason}</p>
            <p className="text-muted">{t.unsupported.body}</p>
            <div>
              <Button size="sm" variant="quiet" onClick={() => setDraft({ ...draft, supported: true })} data-testid="override-unsupported">
                {t.unsupported.override}
              </Button>
            </div>
          </div>
        ) : null}

        {draft && supported ? (
          <ConfigForm
            draft={draft}
            onChange={(next) => {
              setDraft(next);
              setSavedNote(false);
            }}
            valuesSet={setup.valuesSet}
            dirty={dirty}
            busy={busy}
            valuesUrl={`${base}/values`}
            onValueChanged={() => run(async () => ({ ok: true }))}
            onError={(code) => setError(sentence(code))}
          />
        ) : null}
        {draft && supported ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button disabled={busy || !dirty} onClick={save} data-testid="save-config">
              {t.form.save}
            </Button>
            {savedNote ? (
              <span className="text-small text-muted" role="status">
                {t.form.saved}
              </span>
            ) : null}
          </div>
        ) : null}
      </Section>

      {draft && supported ? (
        <Section title={t.test.title}>
          <div className="flex flex-col gap-1.5" data-testid="preview-test" data-status={preview?.status ?? "none"}>
            <p className="text-muted">{t.test.body(page.repo.defaultBranch)}</p>
            {missing.length > 0 ? (
              <Status tone="caution">{t.test.missing(missing.join(", "))}</Status>
            ) : null}
            {preview ? (
              <>
                <Status tone={previewTone[preview.status]}>{t.test.status[preview.status]}</Status>
                {preview.status === "ready" ? <p className="text-muted">{t.test.healthy}</p> : null}
                {preview.failure === "timedOut" ? <p className="text-muted">{t.test.timedOut}</p> : null}
                {preview.failure === "expired" ? <p className="text-muted">{t.test.expired}</p> : null}
                <Rows data-testid="preview-steps">
                  {preview.steps.map((step) => {
                    const log = preview.logs.find((entry) => entry.phase === step.phase);
                    return (
                      <li key={step.phase} className="flex flex-col gap-1 p-1.5" data-testid={`step-${step.phase}`} data-state={step.state}>
                        <div className="flex items-center gap-1.5">
                          <p className="min-w-0 flex-1">{t.test.steps[step.phase]}</p>
                          <Status tone={stepTone[step.state]} className="shrink-0 text-small">
                            {t.test.stepStates[step.state]}
                          </Status>
                        </div>
                        {log ? (
                          <details open={step.state === "failed" || step.state === "running"}>
                            <summary className="text-small text-muted">{t.test.logs}</summary>
                            <pre
                              className="mt-0.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-base border bg-bg p-1 font-mono text-small"
                              data-testid={`log-${step.phase}`}
                            >
                              {log.text || t.test.noLogs}
                            </pre>
                          </details>
                        ) : null}
                      </li>
                    );
                  })}
                </Rows>
              </>
            ) : null}
            <div className="flex flex-wrap items-center gap-1">
              {preview?.status === "ready" ? (
                <LinkButton
                  variant={primary === "open" ? "primary" : "secondary"}
                  href={`/w/${slug}/previews/${preview.id}`}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="open-preview-link"
                >
                  {t.test.open}
                  <ExternalLink aria-hidden size={16} />
                </LinkButton>
              ) : null}
              {preview?.status === "failed" ? (
                <Button variant={primary === "fix" ? "primary" : "secondary"} disabled={busy || analysing} onClick={() => analyse(true)} data-testid="ask-fix">
                  {t.test.fix}
                </Button>
              ) : null}
              <Button
                variant={primary === "test" ? "primary" : "secondary"}
                disabled={busy || !canTest || missing.length > 0}
                onClick={test}
                data-testid="test-preview"
              >
                {preview ? t.test.again : t.test.run}
              </Button>
              {preview?.status === "starting" || preview?.status === "ready" ? (
                <Button variant="quiet" size="sm" disabled={busy} onClick={stop} data-testid="stop-preview">
                  {t.test.stop}
                </Button>
              ) : null}
            </div>
          </div>
        </Section>
      ) : null}
    </PageFrame>
  );
}

function ConfigForm({
  draft,
  onChange,
  valuesSet,
  dirty,
  busy,
  valuesUrl,
  onValueChanged,
  onError,
}: {
  draft: ConfigDraft;
  onChange: (next: ConfigDraft) => void;
  valuesSet: string[];
  dirty: boolean;
  busy: boolean;
  valuesUrl: string;
  onValueChanged: () => void;
  onError: (code: string) => void;
}) {
  const f = t.form;
  const set = <K extends keyof ConfigDraft>(key: K, value: ConfigDraft[K]) => onChange({ ...draft, [key]: value });
  const setEnv = (index: number, patch: Partial<EnvDraft>) =>
    set(
      "env",
      draft.env.map((env, at) => (at === index ? { ...env, ...patch } : env)),
    );

  return (
    <div className="flex flex-col gap-2" data-testid="config-form">
      <div className="flex gap-1.5">
        <Field label={f.runtime} className="flex-1">
          <Select value={draft.runtime} onChange={(event) => set("runtime", event.target.value as PreviewConfig["runtime"])} data-testid="config-runtime">
            {RUNTIMES.map((runtime) => (
              <option key={runtime} value={runtime}>
                {f.runtimes[runtime]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.version} className="w-12">
          <Input value={draft.runtimeVersion} onChange={(event) => set("runtimeVersion", event.target.value)} inputMode="decimal" maxLength={5} {...mono} />
        </Field>
      </div>
      <Field label={f.workdir} hint={f.workdirHint}>
        <Input value={draft.workdir} onChange={(event) => set("workdir", event.target.value)} maxLength={200} {...mono} />
      </Field>
      <Field label={f.install} hint={f.optional}>
        <Input value={draft.install} onChange={(event) => set("install", event.target.value)} maxLength={300} data-testid="config-install" {...mono} />
      </Field>
      <Field label={f.setup} hint={f.setupHint}>
        <Textarea value={draft.setup} onChange={(event) => set("setup", event.target.value)} rows={3} data-testid="config-setup" {...mono} />
      </Field>
      <Field label={f.build} hint={f.optional}>
        <Input value={draft.build} onChange={(event) => set("build", event.target.value)} maxLength={300} data-testid="config-build" {...mono} />
      </Field>
      <Field label={f.start} hint={f.startHint}>
        <Input value={draft.start} onChange={(event) => set("start", event.target.value)} maxLength={300} data-testid="config-start" {...mono} />
      </Field>
      <div className="flex gap-1.5">
        <Field label={f.port} className="w-12">
          <Input value={draft.port} onChange={(event) => set("port", event.target.value)} inputMode="numeric" maxLength={5} data-testid="config-port" {...mono} />
        </Field>
        <Field label={f.healthPath} className="min-w-0 flex-1">
          <Input value={draft.healthPath} onChange={(event) => set("healthPath", event.target.value)} maxLength={200} data-testid="config-health" {...mono} />
        </Field>
      </div>

      <fieldset className="flex flex-col gap-0.5">
        <legend className="text-small font-semibold">{f.services}</legend>
        <div className="flex flex-wrap gap-2 pt-0.5">
          {SERVICES.map((service) => (
            <label key={service} className="inline-flex min-h-5 items-center gap-1">
              <input
                type="checkbox"
                className="size-2.5"
                checked={draft.services.includes(service)}
                onChange={(event) =>
                  set("services", event.target.checked ? [...draft.services, service] : draft.services.filter((one) => one !== service))
                }
                data-testid={`service-${service}`}
              />
              {f.serviceNames[service]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1">
        <h3 className="text-small font-semibold">{t.env.title}</h3>
        {draft.env.length === 0 ? <p className="text-muted">{t.env.empty}</p> : null}
        <ul className="flex flex-col gap-1.5" data-testid="env-list">
          {draft.env.map((env, index) => (
            <li key={index} className="flex flex-col gap-1 rounded-base border bg-surface p-1.5" data-testid="env-row" data-name={env.name} data-source={env.source}>
              <div className="flex items-end gap-1">
                <Field label={t.env.name} className="min-w-0 flex-1">
                  <Input value={env.name} onChange={(event) => setEnv(index, { name: event.target.value })} maxLength={64} data-testid="env-name" {...mono} />
                </Field>
                <Button
                  size="sm"
                  variant="quiet"
                  className="mb-0.5"
                  onClick={() =>
                    set(
                      "env",
                      draft.env.filter((_, at) => at !== index),
                    )
                  }
                  data-testid="env-remove"
                >
                  {t.env.remove}
                </Button>
              </div>
              <Field label={t.env.source}>
                <Select value={env.source} onChange={(event) => setEnv(index, { source: event.target.value as EnvDraft["source"] })} data-testid="env-source">
                  {ENV_SOURCES.map((source) => (
                    <option key={source} value={source}>
                      {t.env.sources[source]}
                    </option>
                  ))}
                </Select>
              </Field>
              {env.source === "generated" ? (
                <Field label={t.env.generator}>
                  <Select value={env.generator} onChange={(event) => setEnv(index, { generator: event.target.value as EnvDraft["generator"] })}>
                    {GENERATORS.map((generator) => (
                      <option key={generator} value={generator}>
                        {t.env.generators[generator]}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              {env.source === "fixed" ? (
                <Field label={t.env.fixedValue}>
                  <Input value={env.value} onChange={(event) => setEnv(index, { value: event.target.value })} maxLength={300} data-testid="env-fixed" {...mono} />
                </Field>
              ) : null}
              {env.source === "provided" ? (
                <TestValue
                  name={env.name}
                  isSet={valuesSet.includes(env.name)}
                  locked={dirty}
                  busy={busy}
                  url={valuesUrl}
                  onChanged={onValueChanged}
                  onError={onError}
                />
              ) : null}
              <Field label={t.env.note}>
                <Input value={env.note} onChange={(event) => setEnv(index, { note: event.target.value })} maxLength={200} />
              </Field>
            </li>
          ))}
        </ul>
        <div>
          <Button
            size="sm"
            onClick={() => set("env", [...draft.env, { name: "", source: "provided", generator: "random_secret", value: "", note: "" }])}
            disabled={draft.env.length >= 60}
            data-testid="env-add"
          >
            {t.env.add}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * One test value. Typed into a password field, sent once, never read back:
 * after saving, the field is empty again and only "Value saved" remains.
 */
function TestValue({
  name,
  isSet,
  locked,
  busy,
  url,
  onChanged,
  onError,
}: {
  name: string;
  isSet: boolean;
  locked: boolean;
  busy: boolean;
  url: string;
  onChanged: () => void;
  onError: (code: string) => void;
}) {
  const [value, setValue] = useState("");
  const [sending, startTransition] = useTransition();
  const send = (method: "PUT" | "DELETE") =>
    startTransition(async () => {
      const result = await api(method, url, method === "PUT" ? { name, value } : { name });
      setValue("");
      if (result.ok) onChanged();
      else onError(result.error);
    });
  return (
    <div className="flex flex-col gap-1" data-testid="test-value" data-set={isSet}>
      <Status tone={isSet ? "positive" : "caution"} className="text-small">
        {isSet ? t.env.valueSet : t.env.valueMissing}
      </Status>
      <Field label={t.env.testValue(name)} hint={locked ? t.env.saveFirst : t.env.testValueHint}>
        <Input
          type="password"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          maxLength={4000}
          disabled={locked}
          data-testid="test-value-input"
          {...mono}
        />
      </Field>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" disabled={locked || busy || sending || value.length === 0} onClick={() => send("PUT")} data-testid="test-value-save">
          {isSet ? t.env.replaceValue : t.env.saveValue}
        </Button>
        {isSet ? (
          <Button size="sm" variant="quiet" disabled={locked || busy || sending} onClick={() => send("DELETE")} data-testid="test-value-remove">
            {t.env.removeValue}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
