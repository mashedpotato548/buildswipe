import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { GitHubAppResult } from "@/features/setup/github-app";
import { PageFrame, PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { githubApp } from "@/server/env";

export const metadata: Metadata = { title: m.setup.github.title };

/** GitHub returns here after "Create the GitHub App". Gone once the App is configured. */
async function Result() {
  await connection();
  if (githubApp()) notFound();
  return (
    <PageFrame title={m.setup.github.title}>
      <GitHubAppResult />
    </PageFrame>
  );
}

export default function GitHubAppSetupPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Result />
    </Suspense>
  );
}
