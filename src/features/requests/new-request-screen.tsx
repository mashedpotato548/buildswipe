"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronLeft } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { Status } from "@/components/ui/status";
import { PageFrame } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import type { RepoOption, RequestView } from "@/server/services/requests";
import { SPEC_LIMITS } from "./spec";

const t = m.requests;

/** A Requester describes what they need, in their own words, on one repository (PROMPT_MVP §6.4). */
export function NewRequestScreen({ slug, repos, canConnect }: { slug: string; repos: RepoOption[]; canConnect: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [repoId, setRepoId] = useState(repos[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const repo = repos.find((option) => option.id === repoId) ?? null;

  const submit = () =>
    startTransition(async () => {
      const result = await api<{ request: RequestView }>("POST", `/api/w/${slug}/requests`, { repoId, text });
      if (!result.ok) {
        setError((t.errors as Record<string, string>)[result.error] ?? (m.team.errors as Record<string, string>)[result.error] ?? m.team.errors.generic);
        return;
      }
      router.push(`/w/${slug}/requests/${result.request.id}`);
    });

  return (
    <PageFrame title={t.create.title}>
      <Link href={`/w/${slug}/requests`} className="-mt-2 inline-flex items-center gap-0.5 self-start text-small text-muted">
        <ChevronLeft aria-hidden size={16} className="rtl:rotate-180" />
        {t.back}
      </Link>
      {repos.length === 0 ? (
        <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2.5" data-testid="no-repos">
          <p>{t.create.noRepos}</p>
          {canConnect ? (
            <div>
              <Link href={`/w/${slug}/repos`} className={buttonClass("primary")}>
                {t.create.connectRepo}
              </Link>
            </div>
          ) : (
            <p className="text-muted">{t.create.askAdmin}</p>
          )}
        </div>
      ) : (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t.create.textLabel} hint={t.create.textHint} error={error}>
            <Textarea
              rows={7}
              required
              minLength={3}
              maxLength={SPEC_LIMITS.text}
              value={text}
              onChange={(event) => setText(event.target.value)}
              data-testid="request-text"
            />
          </Field>
          <Field label={t.create.repoLabel}>
            <Select className="font-mono" value={repoId} onChange={(event) => setRepoId(event.target.value)} data-testid="request-repo">
              {repos.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.fullName}
                </option>
              ))}
            </Select>
          </Field>
          {repo?.missing ? (
            <div className="flex flex-col gap-1 rounded-base border p-1.5" data-testid="repo-not-ready" data-missing={repo.missing}>
              <Status tone="caution">{t.create.missing[repo.missing]}</Status>
              {repo.missing === "claude" ? (
                <div>
                  <Link href={`/w/${slug}/claude/${repo.id}`} className={buttonClass("secondary", "sm")}>
                    {t.create.connectClaude}
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="flex items-center gap-1.5">
            <Button type="submit" variant="primary" disabled={busy || text.trim().length < 3 || !repoId} data-testid="write-sheet">
              {t.create.submit}
            </Button>
            {busy ? (
              <span className="text-small text-muted" role="status">
                {t.create.writing}
              </span>
            ) : null}
          </div>
        </form>
      )}
    </PageFrame>
  );
}
