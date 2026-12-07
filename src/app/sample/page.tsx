import type { Metadata } from "next";
import { SampleDeck } from "@/features/demo/sample-deck";
import { m } from "@/i18n";

export const metadata: Metadata = { title: m.deck.title };

/** The deck with sample cards, open to anyone: nothing here is real data. */
export default function SamplePage() {
  return (
    <main className="h-dvh pt-[env(safe-area-inset-top)]">
      <SampleDeck />
    </main>
  );
}
