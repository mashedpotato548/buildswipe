"use client";

import { useCallback, useMemo, useState } from "react";
import { getDemoCards, isDemoCardId } from "@/features/demo/sample-cards";
import { api } from "@/lib/api";
import { POLL_MS, usePolling } from "@/lib/use-polling";
import type { QaMedia } from "@/server/services/qa";
import { Deck } from "./deck";
import { workspaceDeckKey } from "./deck-storage";
import { postDecision, sendSampleDecision, type DecisionSender } from "./send-decision";
import type { DeckCard, QaCriterion } from "./types";
import type { DeckOptions } from "./use-deck";

/** A card's id is "<request id>:<round>": what the decision route needs to know. */
function requestOf(cardId: string): { id: string; round: number } | null {
  const cut = cardId.lastIndexOf(":");
  const round = Number(cardId.slice(cut + 1));
  return cut > 0 && Number.isInteger(round) ? { id: cardId.slice(0, cut), round } : null;
}

/** The card a notification pointed at comes first; the others keep their order. */
function ordered(cards: DeckCard[], first: string | null): DeckCard[] {
  if (!first) return cards;
  const index = cards.findIndex((card) => card.request?.id === first);
  return index <= 0 ? cards : [cards[index]!, ...cards.slice(0, index), ...cards.slice(index + 1)];
}

/**
 * A workspace's deck: the real cards (PROMPT_MVP §6.9). The list is the
 * server's and is asked for again every five seconds; decisions go to the
 * server, which applies the rules again before anything reaches GitHub.
 *
 * In demo mode (PROMPT_MVP §6.13) the sample cards follow the real ones. They
 * are marked as samples and a decision on one never reaches a repository.
 */
export function WorkspaceDeck({ slug, initial, first = null, demo: initialDemo = null }: { slug: string; initial: DeckCard[]; first?: string | null; demo?: number | null }) {
  const [real, setCards] = useState(() => ordered(initial, first));
  const [demo, setDemo] = useState(initialDemo);
  const cards = useMemo(() => (demo === null ? real : [...real, ...getDemoCards(demo)]), [real, demo]);

  usePolling(async () => {
    const result = await api<{ cards: DeckCard[]; demo?: number | null }>("GET", `/api/w/${slug}/cards`);
    // A failed look changes nothing: the cards on screen stay until the server answers again.
    if (!result.ok) return;
    const next = ordered(result.cards, first);
    setCards((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    setDemo(typeof result.demo === "number" ? result.demo : null);
  }, POLL_MS);

  const options = useMemo<DeckOptions>(() => {
    const sender: DecisionSender = (decision, sendOptions) => {
      if (isDemoCardId(decision.cardId)) return sendSampleDecision(decision, sendOptions);
      const request = requestOf(decision.cardId);
      if (!request) return Promise.resolve({ outcome: "gone" });
      return postDecision(`/api/w/${slug}/cards/${request.id}/decision`, decision, { round: request.round }, sendOptions);
    };
    return { storageKey: workspaceDeckKey(slug), sender };
  }, [slug]);

  const loadQa = useCallback(
    async (card: DeckCard): Promise<QaCriterion[]> => {
      if (!card.request) return card.qa;
      const result = await api<{ media: QaMedia[] }>("GET", `/api/w/${slug}/requests/${card.request.id}/qa`);
      const media = result.ok ? result.media : [];
      return card.qa.map((criterion, index) => {
        const files = media.find((item) => item.index === index);
        return { ...criterion, videoUrl: files?.videoUrl ?? "", posterUrl: files?.posterUrl ?? "", steps: files ? criterion.steps : [] };
      });
    },
    [slug],
  );

  return <Deck cards={cards} reportPending options={options} loadQa={loadQa} />;
}
