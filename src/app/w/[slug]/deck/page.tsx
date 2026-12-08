import type { Metadata } from "next";
import { Suspense } from "react";
import { z } from "zod";
import { DeckLoading } from "@/features/deck/deck-pieces";
import { WorkspaceDeck } from "@/features/deck/workspace-deck";
import { m } from "@/i18n";
import { requireWorkspace } from "@/server/page";
import { listCards } from "@/server/services/cards";
import { demoStamp } from "@/server/services/orgs";
import { requestDeps } from "@/server/services/request-deps";

export const metadata: Metadata = { title: m.deck.title };

/** Only Validators and Admins have a deck; the check is here, on the server. */
async function Cards({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const { db, scope } = await requireWorkspace(slug, "deck.view");
  // A notification opens the deck on its card: `?card=<request id>`.
  const { card } = await searchParams;
  const first = typeof card === "string" && z.uuid().safeParse(card).success ? card : null;
  return <WorkspaceDeck slug={scope.orgSlug} initial={await listCards(db, requestDeps(), scope)} first={first} demo={await demoStamp(db, scope)} />;
}

export default function DeckPage({ params, searchParams }: PageProps<"/w/[slug]/deck">) {
  return (
    <main className="h-full">
      <Suspense fallback={<DeckLoading />}>
        <Cards params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
