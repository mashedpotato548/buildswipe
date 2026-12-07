import type { Metadata } from "next";
import { Suspense } from "react";
import { ReposScreen, type GitHubNotice } from "@/features/repos/repos-screen";
import { PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { githubApp } from "@/server/env";
import { createGitHub } from "@/server/github/client";
import { requireWorkspace } from "@/server/page";
import { listRepoChoices, listRepos, toStatus } from "@/server/services/repos";

export const metadata: Metadata = { title: m.repos.title };

const NOTICES = ["choose", "none", "denied", "failed"] as const;

async function Repos({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const { db, scope } = await requireWorkspace(slug, "workspace.configure");
  const [repos, choices, query] = await Promise.all([listRepos(db, scope), listRepoChoices(db, scope), searchParams]);
  const config = githubApp();
  const notice = NOTICES.find((value) => value === query.github) ?? null;
  return (
    <ReposScreen
      slug={scope.orgSlug}
      githubReady={config !== null}
      installUrl={config ? createGitHub(config).installUrl() : null}
      // The Claude count is not needed for the list: "ready" is refined on the repository's own screen.
      repos={repos.map((repo) => ({
        id: repo.id,
        fullName: `${repo.owner}/${repo.name}`,
        ready: toStatus(repo, { ok: 1, total: 1 }).ready,
      }))}
      choices={choices}
      notice={notice as GitHubNotice}
    />
  );
}

export default function ReposPage({ params, searchParams }: PageProps<"/w/[slug]/repos">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Repos params={params} searchParams={searchParams} />
    </Suspense>
  );
}
