import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Plus } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { can } from "@/features/access/roles";
import { RequestList } from "@/features/requests/request-list";
import { PageFrame, PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { requireWorkspace } from "@/server/page";
import { listRequests } from "@/server/services/requests";

export const metadata: Metadata = { title: m.requests.title };

async function Requests({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { db, scope } = await requireWorkspace(slug);
  const asks = can(scope.role, "request.create");
  // Requesters see their own requests; the people who review see all of them.
  if (!asks && !can(scope.role, "deck.view")) notFound();
  const requests = await listRequests(db, scope);
  return (
    <PageFrame
      title={m.requests.title}
      action={
        asks ? (
          <Link href={`/w/${scope.orgSlug}/requests/new`} className={buttonClass("primary")} data-testid="new-request">
            <Plus aria-hidden size={16} />
            {m.requests.new}
          </Link>
        ) : null
      }
    >
      <RequestList slug={scope.orgSlug} requests={requests} asks={asks} />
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
