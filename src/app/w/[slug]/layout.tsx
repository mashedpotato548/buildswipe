import { Suspense } from "react";
import { AppBar } from "@/features/shell/app-bar";
import { requireWorkspace } from "@/server/page";

async function Bar({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { scope } = await requireWorkspace(slug);
  return <AppBar slug={scope.orgSlug} orgName={scope.orgName} role={scope.role} />;
}

export default function WorkspaceLayout({ children, params }: LayoutProps<"/w/[slug]">) {
  return (
    <div className="flex h-dvh flex-col pt-[env(safe-area-inset-top)]">
      <Suspense fallback={<div className="h-6 shrink-0" />}>
        <Bar params={params} />
      </Suspense>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}
