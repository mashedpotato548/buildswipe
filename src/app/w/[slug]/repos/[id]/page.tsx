import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ChecklistScreen } from "@/features/repos/checklist-screen";
import { PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { githubApp } from "@/server/env";
import { createGitHub } from "@/server/github/client";
import { orNotFound, requireWorkspace } from "@/server/page";
import { listMemberClaude } from "@/server/services/claude-links";
import { repoStatus } from "@/server/services/repos";

export const metadata: Metadata = { title: m.repos.title };

async function Checklist({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { db, scope } = await requireWorkspace(slug, "workspace.configure");
  if (!z.uuid().safeParse(id).success) notFound();
  const config = githubApp();
  const status = await orNotFound(repoStatus(db, config ? createGitHub(config) : null, scope, id));
  const members = await listMemberClaude(db, scope, id);
  return <ChecklistScreen slug={scope.orgSlug} initial={status} initialMembers={members} />;
}

export default function RepoPage({ params }: PageProps<"/w/[slug]/repos/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Checklist params={params} />
    </Suspense>
  );
}
