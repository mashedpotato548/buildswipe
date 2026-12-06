import type { Metadata } from "next";
import { SampleDeck } from "@/features/demo/sample-deck";
import { m } from "@/i18n";

export const metadata: Metadata = { title: m.deck.title };

export default function DeckPage() {
  return (
    <main>
      <SampleDeck />
    </main>
  );
}
