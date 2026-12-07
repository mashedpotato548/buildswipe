"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plug } from "lucide-react";
import { Button, buttonClass, LinkButton } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { PageFrame, Rows, Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";

const t = m.repos;

export type RepoRow = { id: string; fullName: string; ready: boolean };
export type RepoChoiceRow = { grantId: string; fullName: string; isPrivate: boolean; taken: "no" | "here" | "elsewhere" };
export type GitHubNotice = "choose" | "none" | "denied" | "failed" | null;

function sentence(code: string): string {
  const known = t.errors as Record<string, string>;
  return known[code] ?? m.team.errors[code as keyof typeof m.team.errors] ?? m.team.errors.generic;
}

/** The Admin's list of connected repositories, and the way to connect more. */
export function ReposScreen({
  slug,
  githubReady,
  installUrl,
  repos,
  choices,
  notice,
}: {
  slug: string;
  githubReady: boolean;
  installUrl: string | null;
  repos: RepoRow[];
  choices: RepoChoiceRow[];
  notice: GitHubNotice;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const connectGitHub = () =>
    startTransition(async () => {
      const result = await api<{ url: string }>("POST", `/api/w/${slug}/github/connect`);
      if (result.ok) window.location.assign(result.url);
      else setError(sentence(result.error));
    });

  const connectRepo = (grantId: string) =>
    startTransition(async () => {
      const result = await api<{ id: string }>("POST", `/api/w/${slug}/repos`, { grantId });
      if (result.ok) router.push(`/w/${slug}/repos/${result.id}`);
      else {
        setError(sentence(result.error));
        router.refresh();
      }
    });

  const open = choices.filter((choice) => choice.taken === "no");
  // One primary action: choosing a repository when there is a list, connecting GitHub otherwise.
  const connectIsPrimary = open.length === 0 && notice !== "none";

  return (
    <PageFrame
      title={t.title}
      action={
        githubReady ? (
          <Button variant={connectIsPrimary ? "primary" : "secondary"} disabled={busy} onClick={connectGitHub} data-testid="connect-github">
            <Plug aria-hidden size={20} />
            {t.connect}
          </Button>
        ) : null
      }
    >
      {!githubReady ? (
        <p className="rounded-base border bg-surface p-2" data-testid="github-not-configured">
          <Status tone="caution">{t.notConfigured}</Status>
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-negative" data-testid="repos-error">
          {error}
        </p>
      ) : null}
      {notice === "denied" || notice === "failed" ? (
        <p className="rounded-base border bg-surface p-2" data-testid="github-notice">
          <Status tone="caution">{t[notice]}</Status>
        </p>
      ) : null}
      {notice === "none" && installUrl ? (
        <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2" data-testid="github-none">
          <p className="font-semibold">{t.none.title}</p>
          <p className="text-muted">{t.none.body}</p>
          <div>
            <LinkButton variant="primary" href={installUrl}>
              {t.none.install}
            </LinkButton>
          </div>
        </div>
      ) : null}

      {choices.length > 0 ? (
        <Section title={t.choose.title}>
          <p className="text-small text-muted">{t.choose.body}</p>
          <Rows data-testid="repo-choices">
            {choices.map((choice) => (
              <li key={choice.grantId} className="flex items-center gap-1.5 p-1.5" data-testid="repo-choice">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-small font-semibold">{choice.fullName}</p>
                  <p className="text-small text-muted">{t.choose.visibility(choice.isPrivate)}</p>
                </div>
                {choice.taken === "no" ? (
                  <Button
                    size="sm"
                    variant={choice === open[0] ? "primary" : "secondary"}
                    disabled={busy}
                    onClick={() => connectRepo(choice.grantId)}
                    data-testid="repo-connect"
                  >
                    {t.choose.connect}
                  </Button>
                ) : (
                  <p className="shrink-0 text-small text-muted">{t.choose[choice.taken]}</p>
                )}
              </li>
            ))}
          </Rows>
        </Section>
      ) : null}

      {repos.length > 0 ? (
        <Rows data-testid="repos">
          {repos.map((repo) => (
            <li key={repo.id} className="flex items-center gap-1.5 p-1.5" data-testid="repo">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-small font-semibold">{repo.fullName}</p>
                <Status tone={repo.ready ? "positive" : "caution"} className="text-small">
                  {repo.ready ? t.ready : t.setupNeeded}
                </Status>
              </div>
              <Link href={`/w/${slug}/repos/${repo.id}`} className={buttonClass("secondary", "sm")} data-testid="repo-open">
                {t.open}
              </Link>
            </li>
          ))}
        </Rows>
      ) : choices.length === 0 ? (
        <div className="flex flex-col gap-0.5 rounded-base border bg-surface p-2" data-testid="repos-empty">
          <p className="font-semibold">{t.emptyTitle}</p>
          <p className="text-muted">{t.emptyBody}</p>
        </div>
      ) : null}
    </PageFrame>
  );
}
