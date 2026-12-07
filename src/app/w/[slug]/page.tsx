import { Suspense } from "react";
import { redirect } from "next/navigation";
import { homeSection } from "@/features/access/roles";
import { PageLoading } from "@/features/shell/page-frame";
import { requireWorkspace } from "@/server/page";

async function Destination({ params }: { params: Promise<{ slug: string }> }): Promise<never> {
  const { slug } = await params;
  const { scope } = await requireWorkspace(slug);
  redirect(`/w/${scope.orgSlug}/${homeSection(scope.role)}`);
}

export default function WorkspaceHome({ params }: PageProps<"/w/[slug]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Destination params={params} />
    </Suspense>
  );
}
