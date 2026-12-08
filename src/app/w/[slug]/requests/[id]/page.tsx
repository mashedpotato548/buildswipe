import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { RequestScreen } from "@/features/requests/request-screen";
import { PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { orNotFound, requireWorkspace } from "@/server/page";
import { requestDeps } from "@/server/services/request-deps";
import { getRequest } from "@/server/services/requests";

export const metadata: Metadata = { title: m.requests.title };

async function Request({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { db, scope } = await requireWorkspace(slug);
  if (!z.uuid().safeParse(id).success) notFound();
  // A request of another workspace, or a colleague's request for someone who does not review: the same "not found".
  return <RequestScreen slug={scope.orgSlug} initial={await orNotFound(getRequest(db, requestDeps(), scope, id))} />;
}

export default function RequestPage({ params }: PageProps<"/w/[slug]/requests/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Request params={params} />
    </Suspense>
  );
}
