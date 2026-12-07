import { expect, type Locator, type Page, type Request } from "@playwright/test";

/** The card on top of the deck. A card that is flying away is `inert` and does not count. */
export const TOP_CARD = '[data-testid="deck-card"][data-role="top"]:not([inert])';

export const topCard = (page: Page): Locator => page.locator(TOP_CARD);

export const SAMPLE_IDS = [
  "demo-csv-export",
  "demo-last-contacted",
  "demo-quote-discount",
  "demo-orders-filters",
  "demo-invoice-fr",
] as const;

export async function openDeck(page: Page): Promise<void> {
  await page.goto("/sample");
  await expect(topCard(page)).toHaveAttribute("data-card-id", SAMPLE_IDS[0]);
}

export async function expectTop(page: Page, cardId: string): Promise<void> {
  await expect(topCard(page)).toHaveAttribute("data-card-id", cardId);
}

type DragOptions = {
  /** Total movement in px. */
  dx?: number;
  dy?: number;
  /** Number of intermediate moves. */
  steps?: number;
  /** Pause between moves, in ms. ~16 is a calm drag, 2 is a flick. */
  stepDelay?: number;
  /** Rest before lifting, in ms. Above 80 the release has no speed. */
  hold?: number;
};

async function grabPoint(page: Page): Promise<{ x: number; y: number }> {
  const box = await topCard(page).boundingBox();
  if (!box) throw new Error("No top card on screen");
  // The title area: no button underneath.
  return { x: box.x + box.width / 2, y: box.y + 40 };
}

/** Drags the top card with the mouse. */
export async function dragCard(page: Page, options: DragOptions): Promise<void> {
  const { dx = 0, dy = 0, steps = 12, stepDelay = 16, hold = 150 } = options;
  const start = await grabPoint(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(start.x + (dx * i) / steps, start.y + (dy * i) / steps);
    if (stepDelay) await page.waitForTimeout(stepDelay);
  }
  if (hold) await page.waitForTimeout(hold);
  await page.mouse.up();
}

/** Drags with a real touch point (Chromium only), like a finger on a phone. */
export async function touchDrag(
  page: Page,
  options: DragOptions & { from?: { x: number; y: number } },
): Promise<void> {
  const { dx = 0, dy = 0, steps = 12, stepDelay = 16, hold = 150 } = options;
  const start = options.from ?? (await grabPoint(page));
  const client = await page.context().newCDPSession(page);
  const point = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y), id: 1 }];
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: point(start.x, start.y),
  });
  for (let i = 1; i <= steps; i++) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: point(start.x + (dx * i) / steps, start.y + (dy * i) / steps),
    });
    if (stepDelay) await page.waitForTimeout(stepDelay);
  }
  if (hold) await page.waitForTimeout(hold);
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
}

export type SentDecision = {
  id: string;
  cardId: string;
  action: string;
  reason?: string;
  note?: string;
  idempotencyKey: string | null;
};

/** Records every decision the page sends to the server. */
export function recordDecisions(page: Page): SentDecision[] {
  const sent: SentDecision[] = [];
  page.on("request", (request: Request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/demo/decisions")) {
      sent.push({
        ...(request.postDataJSON() as Omit<SentDecision, "idempotencyKey">),
        idempotencyKey: request.headers()["idempotency-key"] ?? null,
      });
    }
  });
  return sent;
}

/** Jumps past the 5-second undo window. Needs `page.clock.install()` first. */
export async function passUndoWindow(page: Page): Promise<void> {
  await page.clock.fastForward(5_200);
}
