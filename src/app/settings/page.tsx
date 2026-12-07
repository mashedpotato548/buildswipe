import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PageLoading } from "@/features/shell/page-frame";
import { requireViewer } from "@/server/page";
import { listOrgsFor } from "@/server/services/orgs";

/** Notifications link here without knowing the workspace: go to the first one's settings. */
async function Destination(): Promise<never> {
  const { viewer, db } = await requireViewer();
  const [first] = await listOrgsFor(db, viewer);
  redirect(first ? `/w/${first.slug}/settings` : "/welcome");
}

export default function SettingsRedirect() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Destination />
    </Suspense>
  );
}
