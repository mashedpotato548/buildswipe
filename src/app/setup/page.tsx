import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Status } from "@/components/ui/status";
import { CreateGitHubApp } from "@/features/setup/github-app";
import { KeyGenerator } from "@/features/setup/key-generator";
import { PageFrame, PageLoading, Rows } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { githubUrls, setupStatus } from "@/server/env";

export const metadata: Metadata = { title: m.setup.title };

const ITEMS = ["auth", "database", "push", "secret", "github", "sandbox", "ai", "storage"] as const;

/**
 * Helps the person deploying the app see what is still missing. It shows
 * yes/no facts and no stored value, and disappears once everything is set.
 */
async function Setup() {
  // Read when the page is asked for, not when the app is built.
  await connection();
  const status = setupStatus();
  if (ITEMS.every((item) => status[item])) notFound();
  return (
    <PageFrame title={m.setup.title}>
      <p className="text-muted">{m.setup.body}</p>
      <Rows data-testid="setup-status">
        {ITEMS.map((item) => (
          <li key={item} className="flex items-center gap-1.5 p-1.5" data-testid={`setup-${item}`} data-ready={status[item]}>
            <p className="min-w-0 flex-1">{m.setup.items[item]}</p>
            <Status tone={status[item] ? "positive" : "caution"}>{status[item] ? m.setup.done : m.setup.missing}</Status>
          </li>
        ))}
      </Rows>
      {status.push && status.secret ? null : <KeyGenerator need={{ push: !status.push, secret: !status.secret }} />}
      {status.github ? null : <CreateGitHubApp githubUrl={githubUrls().webUrl} />}
    </PageFrame>
  );
}

export default function SetupPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Setup />
    </Suspense>
  );
}
