"use client";

import { Suspense, use, useState } from "react";
import { browser } from "react-dom";
import { Deck } from "@/features/deck/deck";
import { DeckLoading } from "@/features/deck/deck-pieces";
import { getSampleCards } from "./sample-cards";

function SampleDeckInBrowser() {
  use(browser());
  const [cards] = useState(() => getSampleCards(Date.now()));
  return <Deck cards={cards} sample />;
}

/** The deck filled with sample cards (step 1, and later demo mode). */
export function SampleDeck() {
  return (
    <Suspense fallback={<DeckLoading />}>
      <SampleDeckInBrowser />
    </Suspense>
  );
}
