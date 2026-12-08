import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { PreviewScreen } from "@/features/preview/preview-screen";
import { PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { orNotFound, requireWorkspace } from "@/server/page";
import { loadPreviewPage } from "@/server/services/preview-page";

export const metadata: Metadata = { title: m.preview.title };

async function Preview({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { db, scope } = await requireWorkspace(slug, "workspace.configure");
  if (!z.uuid().safeParse(id).success) notFound();
  return <PreviewScreen slug={scope.orgSlug} initial={await orNotFound(loadPreviewPage(db, scope, id))} />;
}

export default function PreviewSetupPage({ params }: PageProps<"/w/[slug]/repos/[id]/preview">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Preview params={params} />
    </Suspense>
  );
}
