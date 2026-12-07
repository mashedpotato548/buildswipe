import type { Metadata } from "next";
import { Suspense } from "react";
import { PageFrame, PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { requireWorkspace } from "@/server/page";

export const metadata: Metadata = { title: m.requests.title };

async function Requests({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireWorkspace(slug, "request.create");
  return (
    <PageFrame title={m.requests.title}>
      <div className="flex flex-col gap-0.5 rounded-base border bg-surface p-2.5">
        <p className="font-semibold">{m.requests.emptyTitle}</p>
        <p className="text-muted">{m.requests.emptyBody}</p>
      </div>
    </PageFrame>
  );
}

export default function RequestsPage({ params }: PageProps<"/w/[slug]/requests">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Requests params={params} />
    </Suspense>
  );
}
