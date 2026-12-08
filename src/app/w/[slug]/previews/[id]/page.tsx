import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { OpenPreview } from "@/features/preview/open-preview";
import { m } from "@/i18n";
import { requireWorkspace } from "@/server/page";

// A private page that only leads to a private preview: nothing to index.
export const metadata: Metadata = { title: m.preview.open.title, robots: { index: false, follow: false } };

async function Open({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  // Membership is checked here for the page, and again by the route that hands out the link.
  const { scope } = await requireWorkspace(slug);
  if (!z.uuid().safeParse(id).success) notFound();
  return <OpenPreview slug={scope.orgSlug} previewId={id} backHref={`/w/${scope.orgSlug}`} />;
}

export default function OpenPreviewPage({ params }: PageProps<"/w/[slug]/previews/[id]">) {
  return (
    <Suspense fallback={null}>
      <Open params={params} />
    </Suspense>
  );
}
