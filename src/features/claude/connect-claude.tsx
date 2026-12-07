"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/button";
import { CopyLine } from "@/components/ui/copy-line";
import { Field, Input } from "@/components/ui/field";
import { Status, type Tone } from "@/components/ui/status";
import type { TestFailure } from "@/features/github/run-result";
import { PageFrame } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { POLL_MS, usePolling } from "@/lib/use-polling";

const t = m.claude;

export type ClaudeLinkView = {
  secretName: string | null;
  status: "none" | "untested" | "testing" | "ok" | "failed";
  failure: TestFailure | null;
  runUrl: string | null;
  mode: "subscription" | "api_key";
};

const statusTone: Record<ClaudeLinkView["status"], Tone> = {
  none: "neutral",
  untested: "neutral",
  testing: "caution",
  ok: "positive",
  failed: "negative",
};

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-1.5 p-2" data-testid={`claude-step-${number}`}>
      <p className="font-semibold">
        <span className="text-muted tabular-nums">{number}. </span>
        {title}
      </p>
      {children}
    </li>
  );
}

/**
 * "Connect Claude" (PROMPT_MVP §5.1): a guide, not a form for the token.
 * The only thing typed here is the NAME of a GitHub secret.
 */
export function ConnectClaude({
  slug,
  repoId,
  fullName,
  suggestedName,
  initial,
}: {
  slug: string;
  repoId: string;
  fullName: string;
  suggestedName: string;
  initial: ClaudeLinkView;
}) {
  const [link, setLink] = useState(initial);
  const [name, setName] = useState(initial.secretName ?? suggestedName);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, startTransition] = useTransition();
  const base = `/api/w/${slug}/repos/${repoId}/claude`;
  const subscription = link.mode === "subscription";

  usePolling(
    async () => {
      const result = await api<{ link: ClaudeLinkView }>("GET", base);
      if (result.ok) setLink(result.link);
    },
    POLL_MS,
    link.status === "testing",
  );

  const sentence = (code: string) =>
    (t.errors as Record<string, string>)[code] ??
    (m.team.errors as Record<string, string>)[code] ??
    m.team.errors.generic;

  const save = () =>
    startTransition(async () => {
      const result = await api<{ link: ClaudeLinkView }>("PUT", base, { secretName: name });
      if (result.ok) {
        setLink(result.link);
        setName(result.link.secretName ?? name);
        setError(null);
        setSaved(true);
      } else {
        setError(sentence(result.error));
        setSaved(false);
      }
    });

  const runTest = () =>
    startTransition(async () => {
      const result = await api<{ link: ClaudeLinkView }>("POST", `${base}/test`);
      if (result.ok) {
        setLink(result.link);
        setError(null);
      } else setError(sentence(result.error));
    });

  const canTest = link.status !== "none" && link.status !== "testing";
  const steps = subscription ? { name: 4, test: 5 } : { name: 0, test: 1 };

  return (
    <PageFrame title={t.title}>
      <Link href={`/w/${slug}/claude`} className="-mt-2 inline-flex items-center gap-0.5 self-start text-small text-muted">
        <ChevronLeft aria-hidden size={16} />
        <span className="font-mono">{fullName}</span>
      </Link>
      <p className="text-muted">{subscription ? t.intro : t.apiKeyIntro}</p>

      <ol className="divide-y rounded-base border bg-surface">
        {subscription ? (
          <>
            <Step number={1} title={t.install.title}>
              <p className="text-muted">{t.install.body}</p>
              <CopyLine label={t.install.mac} value="curl -fsSL https://claude.ai/install.sh | bash" />
              <CopyLine label={t.install.windows} value="irm https://claude.ai/install.ps1 | iex" />
            </Step>
            <Step number={2} title={t.token.title}>
              <p className="text-muted">{t.token.body}</p>
              <CopyLine value="claude setup-token" />
            </Step>
            <Step number={3} title={t.secret.title}>
              <ol className="flex list-decimal flex-col gap-0.5 ps-2.5 text-muted">
                {t.secret.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <div>
                <LinkButton
                  size="sm"
                  href={`https://github.com/${fullName}/settings/secrets/actions`}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="open-secrets"
                >
                  {t.secret.open}
                  <ExternalLink aria-hidden size={16} />
                </LinkButton>
              </div>
              <p className="text-small text-muted">{t.secret.note}</p>
            </Step>
            <Step number={steps.name} title={t.name.title}>
              <form
                className="flex flex-col gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  save();
                }}
              >
                <Field label={t.name.label} hint={saved ? t.name.saved : t.name.hint} error={error}>
                  <Input
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      setSaved(false);
                    }}
                    className="font-mono"
                    autoCapitalize="characters"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={60}
                    data-testid="secret-name"
                  />
                </Field>
                <div>
                  <Button type="submit" disabled={busy} variant={link.status === "none" ? "primary" : "secondary"} data-testid="save-secret-name">
                    {t.name.save}
                  </Button>
                </div>
              </form>
            </Step>
          </>
        ) : null}

        <Step number={steps.test} title={t.test.title}>
          <p className="text-muted">{t.test.body}</p>
          <div className="flex flex-col gap-0.5" data-testid="claude-status" data-status={link.status}>
            <Status tone={statusTone[link.status]}>{t.status[link.status]}</Status>
            {link.status === "failed" && link.failure ? (
              <p className="text-muted" data-testid="claude-failure" data-failure={link.failure}>
                {t.failures[link.failure]}
              </p>
            ) : null}
            {!subscription && error ? (
              <p role="alert" className="text-negative">
                {error}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant={link.status === "none" && subscription ? "secondary" : "primary"}
              disabled={busy || (subscription && !canTest)}
              onClick={runTest}
              data-testid="run-claude-test"
            >
              {t.test.run}
            </Button>
            {link.runUrl ? (
              <LinkButton variant="quiet" size="sm" href={link.runUrl} target="_blank" rel="noreferrer">
                {t.test.viewRun}
                <ExternalLink aria-hidden size={16} />
              </LinkButton>
            ) : null}
          </div>
        </Step>
      </ol>
    </PageFrame>
  );
}
