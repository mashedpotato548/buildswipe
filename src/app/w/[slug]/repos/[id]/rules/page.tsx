import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { RepoSettingsScreen } from "@/features/repos/repo-settings-screen";
import { PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { githubApp } from "@/server/env";
import { createGitHub } from "@/server/github/client";
import { orNotFound, requireWorkspace } from "@/server/page";
import { repoSettings } from "@/server/services/repo-settings";

export const metadata: Metadata = { title: m.repoSettings.title };

/** The rules of one repository (PROMPT_MVP §6.10). Admin only: checked here and again in the service. */
async function Rules({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { db, scope } = await requireWorkspace(slug, "workspace.configure");
  if (!z.uuid().safeParse(id).success) notFound();
  const config = githubApp();
  const view = await orNotFound(repoSettings(db, config ? createGitHub(config) : null, scope, id));
  return <RepoSettingsScreen slug={scope.orgSlug} initial={view} />;
}

export default function RepoRulesPage({ params }: PageProps<"/w/[slug]/repos/[id]/rules">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Rules params={params} />
    </Suspense>
  );
}
