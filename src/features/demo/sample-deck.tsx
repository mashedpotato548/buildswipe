"use client";

import { Suspense, use, useState } from "react";
import { browser } from "react-dom";
import { Deck } from "@/features/deck/deck";
import { DeckLoading } from "@/features/deck/deck-pieces";
import { getSampleCards } from "./sample-cards";

function SampleDeckInBrowser({ reportPending }: { reportPending: boolean }) {
  use(browser());
  const [cards] = useState(() => getSampleCards(Date.now()));
  return <Deck cards={cards} sample reportPending={reportPending} />;
}

/**
 * The deck filled with sample cards: the public sample, and what a workspace
 * shows until real cards exist (step 7).
 */
export function SampleDeck({ reportPending = false }: { reportPending?: boolean }) {
  return (
    <Suspense fallback={<DeckLoading />}>
      <SampleDeckInBrowser reportPending={reportPending} />
    </Suspense>
  );
}
