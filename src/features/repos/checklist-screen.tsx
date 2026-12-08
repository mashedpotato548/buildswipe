"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { Button, buttonClass, LinkButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Status, type Tone } from "@/components/ui/status";
import type { ChecklistItem, ItemState } from "@/features/github/checklist";
import { PageFrame, Rows } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { POLL_MS, usePolling } from "@/lib/use-polling";

const t = m.checklist;

export type RepoStatusView = {
  id: string;
  fullName: string;
  defaultBranch: string;
  checklist: ChecklistItem[];
  ready: boolean;
  workflows: "missing" | "outdated" | "current";
  setupPullUrl: string | null;
  claude: { ok: number; total: number };
};

export type MemberClaudeView = {
  name: string | null;
  email: string;
  status: "none" | "untested" | "testing" | "ok" | "failed";
  secretName: string | null;
};

const tone: Record<ItemState, Tone> = {
  done: "positive",
  todo: "negative",
  waiting: "caution",
  later: "neutral",
  advice: "neutral",
};

const memberTone: Record<MemberClaudeView["status"], Tone> = {
  none: "neutral",
  untested: "neutral",
  testing: "caution",
  ok: "positive",
  failed: "negative",
};

function Line({
  item,
  state,
  title,
  children,
}: {
  item: ChecklistItem["key"];
  state: ItemState;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex flex-col gap-1.5 p-2" data-testid={`check-${item}`} data-state={state}>
      <div className="flex items-start gap-1.5">
        <p className="min-w-0 flex-1 font-semibold">{title}</p>
        <Status tone={tone[state]} className="shrink-0 text-small">
          {t.states[state]}
        </Status>
      </div>
      {children}
    </li>
  );
}

function Steps({ steps }: { steps: readonly string[] }) {
  return (
    <ol className="flex list-decimal flex-col gap-0.5 ps-2.5 text-muted">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

/**
 * The connection checklist of one repository (PROMPT_MVP §6.2): each line is
 * green or not, re-read from GitHub every few seconds, with click-by-click
 * instructions for the CTO under every line that is not green.
 */
export function ChecklistScreen({
  slug,
  initial,
  initialMembers,
}: {
  slug: string;
  initial: RepoStatusView;
  initialMembers: MemberClaudeView[];
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [members, setMembers] = useState(initialMembers);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const base = `/api/w/${slug}/repos/${status.id}`;

  const refresh = async () => {
    const result = await api<{ status: RepoStatusView; members: MemberClaudeView[] }>("GET", base);
    if (result.ok) {
      setStatus(result.status);
      setMembers(result.members);
    }
  };
  usePolling(refresh, POLL_MS);

  const propose = () =>
    startTransition(async () => {
      const result = await api<{ url: string }>("POST", `${base}/setup`);
      setError(
        result.ok
          ? null
          : result.error === "conflict"
            ? t.workflows.conflict
            : (m.team.errors[result.error as keyof typeof m.team.errors] ?? m.team.errors.generic),
      );
      await refresh();
    });

  const disconnect = () =>
    startTransition(async () => {
      const result = await api("DELETE", base);
      if (result.ok) router.push(`/w/${slug}/repos`);
      else setError(m.team.errors.generic);
    });

  const state = (key: ChecklistItem["key"]) => status.checklist.find((item) => item.key === key)?.state ?? "todo";
  // One primary action: the pull request waiting to be merged, else the first thing that still blocks.
  const waitingForMerge = status.checklist.some((item) => item.key === "workflows" && item.state === "waiting");
  const firstTodo = waitingForMerge ? null : status.checklist.find((item) => item.state === "todo")?.key;
  const repoUrl = `https://github.com/${status.fullName}`;

  return (
    <PageFrame title={status.fullName} mono>
      <Link href={`/w/${slug}/repos`} className="-mt-2 inline-flex items-center gap-0.5 self-start text-small text-muted">
        <ChevronLeft aria-hidden size={16} />
        {t.back}
      </Link>
      {error ? (
        <p role="alert" className="text-negative" data-testid="checklist-error">
          {error}
        </p>
      ) : null}

      <Rows data-testid="checklist" data-ready={status.ready}>
        <Line item="app" state={state("app")} title={t.app.title}>
          {state("app") === "todo" ? (
            <>
              <p className="text-muted">{t.app.todo}</p>
              <Steps steps={t.app.steps} />
            </>
          ) : null}
        </Line>

        <Line item="workflows" state={state("workflows")} title={t.workflows.title}>
          {state("workflows") === "todo" && state("app") === "done" ? (
            <>
              <p className="text-muted">{status.workflows === "outdated" ? t.workflows.outdated : t.workflows.todo}</p>
              <div>
                <Button
                  variant={firstTodo === "workflows" ? "primary" : "secondary"}
                  disabled={busy}
                  onClick={propose}
                  data-testid="propose-setup"
                >
                  {status.workflows === "outdated" ? t.workflows.update : t.workflows.propose}
                </Button>
              </div>
            </>
          ) : null}
          {state("workflows") === "waiting" ? (
            <>
              <p className="text-muted">{t.workflows.waiting}</p>
              <Steps steps={t.workflows.steps} />
              {status.setupPullUrl ? (
                <div>
                  <LinkButton variant="primary" href={status.setupPullUrl} target="_blank" rel="noreferrer" data-testid="open-pull">
                    {t.workflows.openPull}
                    <ExternalLink aria-hidden size={16} />
                  </LinkButton>
                </div>
              ) : null}
            </>
          ) : null}
        </Line>

        <Line item="claude" state={state("claude")} title={t.claude.title}>
          <p className="text-muted">{t.claude.body}</p>
          {members.length > 0 ? (
            <ul className="flex flex-col gap-0.5" data-testid="claude-members">
              {members.map((member) => (
                <li key={member.email} className="flex items-center gap-1.5 text-small" data-testid="claude-member">
                  <span className="min-w-0 flex-1 truncate">{member.name ?? member.email}</span>
                  <Status tone={memberTone[member.status]} className="shrink-0">
                    {t.claude.status[member.status]}
                  </Status>
                </li>
              ))}
            </ul>
          ) : null}
          {state("claude") !== "done" ? (
            <div>
              <Link
                href={`/w/${slug}/claude/${status.id}`}
                className={buttonClass(firstTodo === "claude" ? "primary" : "secondary")}
                data-testid="open-claude"
              >
                {t.claude.connect}
              </Link>
            </div>
          ) : null}
        </Line>

        <Line item="preview" state={state("preview")} title={t.preview.title}>
          <p className="text-muted">{state("preview") === "done" ? t.preview.done : t.preview.body}</p>
          <div>
            <Link
              href={`/w/${slug}/repos/${status.id}/preview`}
              // The next thing to do once nothing that blocks is left.
              className={buttonClass(state("preview") !== "done" && firstTodo === undefined && !waitingForMerge ? "primary" : "secondary")}
              data-testid="open-preview-setup"
            >
              {state("preview") === "done" ? t.preview.review : t.preview.open}
            </Link>
          </div>
        </Line>

        <Line item="branch" state={state("branch")} title={t.branch.title}>
          {state("branch") === "advice" ? (
            <>
              <p className="text-muted">{t.branch.advice(status.defaultBranch)}</p>
              <Steps steps={t.branch.steps} />
            </>
          ) : null}
        </Line>
      </Rows>
      <p className="text-small text-muted">{t.refreshed}</p>

      <Rows>
        <li className="flex items-center gap-1.5 p-1.5">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{m.repoSettings.open}</p>
            <p className="text-small text-muted">{m.repoSettings.openBody}</p>
          </div>
          <Link href={`/w/${slug}/repos/${status.id}/rules`} className={buttonClass("secondary", "sm")} data-testid="open-rules">
            {m.settings.workspace.open}
          </Link>
        </li>
      </Rows>

      <div className="flex flex-wrap gap-1">
        <LinkButton href={repoUrl} target="_blank" rel="noreferrer" size="sm">
          GitHub
          <ExternalLink aria-hidden size={16} />
        </LinkButton>
        <Button size="sm" variant="quiet" disabled={busy} onClick={() => setDisconnecting(true)} data-testid="disconnect-open">
          {t.disconnect}
        </Button>
      </div>

      <Sheet
        open={disconnecting}
        onOpenChange={setDisconnecting}
        title={t.disconnectTitle(status.fullName)}
        description={t.disconnectBody}
      >
        <Button variant="primary" className="w-full" disabled={busy} onClick={disconnect} data-testid="disconnect-confirm">
          {t.disconnectConfirm}
        </Button>
      </Sheet>
    </PageFrame>
  );
}
