import type { Metadata } from "next";
import { Suspense } from "react";
import { DeckLoading } from "@/features/deck/deck-pieces";
import { SampleDeck } from "@/features/demo/sample-deck";
import { m } from "@/i18n";
import { requireWorkspace } from "@/server/page";

export const metadata: Metadata = { title: m.deck.title };

/** Only Validators and Admins have a deck; the check is here, on the server. */
async function WorkspaceDeck({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireWorkspace(slug, "deck.view");
  // Sample cards until requests produce real ones (step 7).
  return <SampleDeck reportPending />;
}

export default function DeckPage({ params }: PageProps<"/w/[slug]/deck">) {
  return (
    <main className="h-full">
      <Suspense fallback={<DeckLoading />}>
        <WorkspaceDeck params={params} />
      </Suspense>
    </main>
  );
}
