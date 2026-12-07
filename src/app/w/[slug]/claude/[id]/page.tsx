import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ConnectClaude } from "@/features/claude/connect-claude";
import { suggestSecretName } from "@/features/github/secret-name";
import { PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { githubApp } from "@/server/env";
import { createGitHub } from "@/server/github/client";
import { orNotFound, requireWorkspace } from "@/server/page";
import { myClaudeLink } from "@/server/services/claude-links";
import { getRepo } from "@/server/services/repos";

export const metadata: Metadata = { title: m.claude.title };

async function Guide({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { db, viewer, scope } = await requireWorkspace(slug, "request.create");
  if (!z.uuid().safeParse(id).success) notFound();
  const config = githubApp();
  const repo = await orNotFound(getRepo(db, scope, id));
  const link = await myClaudeLink(db, config ? createGitHub(config) : null, scope, repo.id);
  return (
    <ConnectClaude
      slug={scope.orgSlug}
      repoId={repo.id}
      fullName={`${repo.owner}/${repo.name}`}
      suggestedName={suggestSecretName(viewer.name ?? viewer.email)}
      initial={link}
    />
  );
}

export default function ClaudeGuidePage({ params }: PageProps<"/w/[slug]/claude/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Guide params={params} />
    </Suspense>
  );
}
