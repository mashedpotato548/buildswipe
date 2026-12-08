import type { Metadata } from "next";
import { Suspense } from "react";
import { can } from "@/features/access/roles";
import { NewRequestScreen } from "@/features/requests/new-request-screen";
import { PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { requireWorkspace } from "@/server/page";
import { requestDeps } from "@/server/services/request-deps";
import { requestOptions } from "@/server/services/requests";

export const metadata: Metadata = { title: m.requests.create.title };

async function NewRequest({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { db, scope } = await requireWorkspace(slug, "request.create");
  return <NewRequestScreen slug={scope.orgSlug} repos={await requestOptions(db, scope, requestDeps().github)} canConnect={can(scope.role, "workspace.configure")} />;
}

export default function NewRequestPage({ params }: PageProps<"/w/[slug]/requests/new">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewRequest params={params} />
    </Suspense>
  );
}
