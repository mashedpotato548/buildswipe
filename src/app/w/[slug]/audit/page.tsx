import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditScreen } from "@/features/audit/audit-screen";
import { PageLoading } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { requireWorkspace } from "@/server/page";
import { listAudit } from "@/server/services/audit";

export const metadata: Metadata = { title: m.audit.title };

/** The audit log (PROMPT_MVP §6.12), for Admins and Validators: checked here, on the server. */
async function Audit({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { db, scope } = await requireWorkspace(slug, "audit.view");
  const page = await listAudit(db, scope);
  return <AuditScreen slug={scope.orgSlug} initial={page.entries} initialNext={page.next} />;
}

export default function AuditPage({ params }: PageProps<"/w/[slug]/audit">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Audit params={params} />
    </Suspense>
  );
}
