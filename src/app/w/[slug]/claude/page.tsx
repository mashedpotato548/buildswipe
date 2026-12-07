import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { buttonClass } from "@/components/ui/button";
import { PageFrame, PageLoading, Rows, Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { requireWorkspace } from "@/server/page";
import { listRepos } from "@/server/services/repos";

export const metadata: Metadata = { title: m.claude.title };

async function ClaudeRepos({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { db, scope } = await requireWorkspace(slug, "request.create");
  const repos = await listRepos(db, scope);
  if (repos.length === 1) redirect(`/w/${scope.orgSlug}/claude/${repos[0]!.id}`);
  return (
    <PageFrame title={m.claude.title}>
      {repos.length === 0 ? (
        <p className="rounded-base border bg-surface p-2 text-muted" data-testid="claude-no-repos">
          {m.claude.noRepos}
        </p>
      ) : (
        <Section title={m.claude.chooseRepo}>
          <Rows data-testid="claude-repos">
            {repos.map((repo) => (
              <li key={repo.id} className="flex items-center gap-1.5 p-1.5">
                <p className="min-w-0 flex-1 truncate font-mono text-small font-semibold">
                  {repo.owner}/{repo.name}
                </p>
                <Link href={`/w/${scope.orgSlug}/claude/${repo.id}`} className={buttonClass("secondary", "sm")}>
                  {m.repos.open}
                </Link>
              </li>
            ))}
          </Rows>
        </Section>
      )}
    </PageFrame>
  );
}

export default function ClaudePage({ params }: PageProps<"/w/[slug]/claude">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ClaudeRepos params={params} />
    </Suspense>
  );
}
