import { Suspense } from "react";
import { redirect } from "next/navigation";
import { DeckLoading } from "@/features/deck/deck-pieces";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listOrgsFor } from "@/server/services/orgs";

/**
 * Where the installed app opens. Sends each person to their own deck, and
 * visitors of an unconfigured deployment to the sample.
 */
async function Destination(): Promise<never> {
  const session = await getSession();
  if (session.status === "notConfigured") redirect("/sample");
  if (session.status !== "ok") redirect("/");
  const [first] = await listOrgsFor(getDb(), session.viewer);
  redirect(first ? `/w/${first.slug}` : "/welcome");
}

export default function DeckPage() {
  return (
    <main className="h-dvh pt-[env(safe-area-inset-top)]">
      <Suspense fallback={<DeckLoading />}>
        <Destination />
      </Suspense>
    </main>
  );
}
