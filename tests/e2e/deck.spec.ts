import { expect, test } from "@playwright/test";
import {
  SAMPLE_IDS,
  dragCard,
  expectTop,
  openDeck,
  passUndoWindow,
  recordDecisions,
  topCard,
  touchDrag,
} from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test.describe("swipe gestures", () => {
  test("a long drag to the right merges: the card leaves, the next one is on top", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");

    await dragCard(page, { dx: 220 });

    await expectTop(page, SAMPLE_IDS[1]);
    await expect(page.getByTestId("deck-undo")).toContainText("Merging");
    // Nothing irreversible leaves the device during the undo window.
    expect(sent).toHaveLength(0);

    await passUndoWindow(page);
    await expect(page.getByTestId("deck-count")).toHaveText("4 cards waiting");
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ cardId: SAMPLE_IDS[0], action: "merge" });
    expect(sent[0].idempotencyKey).toBe(sent[0].id);
  });

  test("a short, slow drag returns the card to its place", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);

    await dragCard(page, { dx: 80, hold: 200 });

    await expectTop(page, SAMPLE_IDS[0]);
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");
    await expect(topCard(page)).toHaveCSS("transform", /matrix\(1, 0, 0, 1, 0, 0\)|none/);
    await passUndoWindow(page);
    expect(sent).toHaveLength(0);
  });

  test("a short but fast flick is enough (distance and speed together)", async ({ page }) => {
    await openDeck(page);
    // Same distance as the previous test, but fast and without a rest.
    await dragCard(page, { dx: 80, steps: 4, stepDelay: 8, hold: 0 });
    await expectTop(page, SAMPLE_IDS[1]);
    await expect(page.getByTestId("deck-undo")).toContainText("Merging");
  });

  test("the hint grows with the drag and the card follows the pointer", async ({ page }) => {
    await openDeck(page);
    const box = await topCard(page).boundingBox();
    if (!box) throw new Error("no card");
    const hint = topCard(page).getByTestId("swipe-hint").first();
    await expect(hint).toHaveCSS("opacity", "0");

    await page.mouse.move(box.x + box.width / 2, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + 40, { steps: 4 });
    const partial = Number(await hint.evaluate((el) => getComputedStyle(el).opacity));
    const moved = await topCard(page).boundingBox();
    await page.mouse.move(box.x + box.width / 2 + 200, box.y + 40, { steps: 6 });
    const full = Number(await hint.evaluate((el) => getComputedStyle(el).opacity));
    await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 6 });
    await page.waitForTimeout(150);
    await page.mouse.up();

    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(1);
    expect(full).toBe(1);
    expect(moved && moved.x).toBeGreaterThan(box.x + 20);
    // Dragged back to the start and released: no decision.
    await expectTop(page, SAMPLE_IDS[0]);
  });

  test("only transform and opacity change during a drag (no layout work)", async ({ page }) => {
    await openDeck(page);
    const card = topCard(page);
    const before = await card.evaluate((el) => {
      const h = el as HTMLElement;
      return { left: h.offsetLeft, top: h.offsetTop, width: h.offsetWidth, height: h.offsetHeight };
    });
    const box = await card.boundingBox();
    if (!box) throw new Error("no card");
    await page.mouse.move(box.x + box.width / 2, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 90, box.y + 10, { steps: 8 });

    const during = await card.evaluate((el) => {
      const h = el as HTMLElement;
      return {
        left: h.offsetLeft,
        top: h.offsetTop,
        width: h.offsetWidth,
        height: h.offsetHeight,
        inline: h.style.cssText,
      };
    });
    await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 4 });
    await page.waitForTimeout(150);
    await page.mouse.up();

    expect({ left: during.left, top: during.top, width: during.width, height: during.height }).toEqual(before);
    const animated = during.inline
      .split(";")
      .map((rule) => rule.split(":")[0].trim())
      .filter(Boolean);
    for (const property of animated) {
      expect(["transform", "opacity", "will-change", "z-index"]).toContain(property);
    }
  });

  test("a drag down means nothing", async ({ page }) => {
    await openDeck(page);
    await dragCard(page, { dy: 260 });
    await expectTop(page, SAMPLE_IDS[0]);
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");
  });

  test("a drag to the left asks for a reason before rejecting", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);

    await dragCard(page, { dx: -220 });

    const sheet = page.getByRole("dialog", { name: "Why are you rejecting this?" });
    await expect(sheet).toBeVisible();
    // The card is still there until a reason is given.
    await expectTop(page, SAMPLE_IDS[0]);

    await page.getByTestId("confirm-reject").click();
    await expect(sheet.getByRole("alert")).toHaveText("Pick a reason or write a note.");
    await expectTop(page, SAMPLE_IDS[0]);

    await sheet.getByRole("radio", { name: "Too risky" }).click();
    await sheet.getByLabel("Add a note").fill("Wait for the pricing review.");
    await page.getByTestId("confirm-reject").click();

    await expect(sheet).toBeHidden();
    await expectTop(page, SAMPLE_IDS[1]);
    await expect(page.getByTestId("deck-undo")).toContainText("Rejecting");
    await passUndoWindow(page);
    await expect(page.getByTestId("deck-count")).toHaveText("4 cards waiting");
    await expect.poll(() => sent.length).toBe(1);
    expect(sent).toEqual([
      expect.objectContaining({
        cardId: SAMPLE_IDS[0],
        action: "reject",
        reason: "tooRisky",
        note: "Wait for the pricing review.",
      }),
    ]);
  });

  test("closing the reject sheet keeps the card", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);
    await dragCard(page, { dx: -220 });
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expectTop(page, SAMPLE_IDS[0]);
    await passUndoWindow(page);
    expect(sent).toHaveLength(0);
  });

  test("a drag up asks what should change", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);

    await dragCard(page, { dy: -240 });

    const sheet = page.getByRole("dialog", { name: "What should change?" });
    await expect(sheet).toBeVisible();
    await page.getByTestId("confirm-changes").click();
    await expect(sheet.getByRole("alert")).toHaveText("Write what should change.");

    await sheet.getByLabel("Your feedback").fill("Put the button next to the search field.");
    await page.getByTestId("confirm-changes").click();

    await expectTop(page, SAMPLE_IDS[1]);
    await expect(page.getByTestId("deck-undo")).toContainText("Requesting changes");
    await passUndoWindow(page);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent).toEqual([
      expect.objectContaining({
        cardId: SAMPLE_IDS[0],
        action: "changes",
        note: "Put the button next to the search field.",
      }),
    ]);
  });
});

test.describe("touch", () => {
  test.skip(({ hasTouch }) => !hasTouch, "phone only");

  test("a finger swipe to the right merges", async ({ page }) => {
    await openDeck(page);
    await touchDrag(page, { dx: 230 });
    await expectTop(page, SAMPLE_IDS[1]);
    await expect(page.getByTestId("deck-undo")).toContainText("Merging");
  });

  test("a finger swipe up opens the changes sheet instead of scrolling the page", async ({ page }) => {
    await openDeck(page);
    await touchDrag(page, { dy: -260 });
    await expect(page.getByRole("dialog", { name: "What should change?" })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("a touch starting on the screen edge is left to the browser's back gesture", async ({ page }) => {
    await openDeck(page);
    const box = await topCard(page).boundingBox();
    if (!box) throw new Error("no card");
    // The card has a 16 px margin; x = 18 is on the card and inside the 20 px edge zone.
    await touchDrag(page, { from: { x: 18, y: box.y + 40 }, dx: 260 });
    await expectTop(page, SAMPLE_IDS[0]);
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");
  });

  test("a tap on the QA score opens the player, a drag starting on it does not", async ({ page }) => {
    await openDeck(page);
    const qa = topCard(page).getByTestId("open-qa");
    const box = await qa.boundingBox();
    if (!box) throw new Error("no qa button");
    await touchDrag(page, {
      from: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      dx: 40,
      hold: 200,
    });
    await expect(page.getByTestId("qa-player")).toBeHidden();
    await qa.tap();
    await expect(page.getByTestId("qa-player")).toBeVisible();
  });
});

test.describe("undo", () => {
  test("the Undo button brings the card back and nothing is sent", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);
    await dragCard(page, { dx: 220 });
    await expectTop(page, SAMPLE_IDS[1]);

    await page.getByTestId("undo").click();

    await expectTop(page, SAMPLE_IDS[0]);
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");
    await passUndoWindow(page);
    expect(sent).toHaveLength(0);
  });

  test("Z undoes the last decision", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);
    await page.keyboard.press("ArrowRight");
    await expectTop(page, SAMPLE_IDS[1]);
    await page.keyboard.press("z");
    await expectTop(page, SAMPLE_IDS[0]);
    await passUndoWindow(page);
    expect(sent).toHaveLength(0);
  });

  test("undo is gone after five seconds", async ({ page }) => {
    await openDeck(page);
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("undo")).toBeVisible();
    await passUndoWindow(page);
    await expect(page.getByTestId("undo")).toBeHidden();
    await page.keyboard.press("z");
    await expectTop(page, SAMPLE_IDS[1]);
  });
});

test.describe("keyboard and buttons", () => {
  test("arrow keys decide, L sets aside", async ({ page }) => {
    await openDeck(page);

    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("dialog", { name: "Why are you rejecting this?" })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("dialog", { name: "What should change?" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expectTop(page, SAMPLE_IDS[0]);

    await page.keyboard.press("l");
    await expectTop(page, SAMPLE_IDS[1]);
    await expect(page.getByTestId("deck-undo")).toContainText("Set aside for 30 minutes");

    await page.keyboard.press("ArrowRight");
    await expectTop(page, SAMPLE_IDS[2]);
  });

  test("typing in a sheet never triggers a shortcut", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);
    await page.keyboard.press("ArrowUp");
    const field = page.getByLabel("Your feedback");
    await expect(field).toBeFocused();
    await page.keyboard.type("zlz");
    await page.keyboard.press("ArrowRight");
    await expect(field).toHaveValue("zlz");
    await page.keyboard.press("Escape");
    await expectTop(page, SAMPLE_IDS[0]);
    await passUndoWindow(page);
    expect(sent).toHaveLength(0);
  });

  test("every gesture has a button", async ({ page }) => {
    await openDeck(page);

    await page.getByTestId("action-reject").click();
    await expect(page.getByRole("dialog", { name: "Why are you rejecting this?" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByTestId("action-changes").click();
    await expect(page.getByRole("dialog", { name: "What should change?" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByTestId("action-later").click();
    await expectTop(page, SAMPLE_IDS[1]);

    await page.getByTestId("action-merge").click();
    await expectTop(page, SAMPLE_IDS[2]);
  });

  test("a double press on Merge decides one card only", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);
    await page.getByTestId("action-merge").dblclick();
    // Second press lands on the next card, which is a different card: allowed.
    // What must never happen is two decisions for the same card.
    await passUndoWindow(page);
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    const cardIds = sent.map((d) => d.cardId);
    expect(new Set(cardIds).size).toBe(cardIds.length);
    expect(new Set(sent.map((d) => d.id)).size).toBe(sent.length);
  });
});

test.describe("merge is refused when it is not safe", () => {
  async function goToCard(page: import("@playwright/test").Page, index: number) {
    await openDeck(page);
    for (let i = 0; i < index; i++) await page.keyboard.press("l");
    await expectTop(page, SAMPLE_IDS[index]);
  }

  test("a failed QA test: the card resists a swipe, returns and says why", async ({ page }) => {
    const sent = recordDecisions(page);
    await goToCard(page, 2);
    const box = await topCard(page).boundingBox();
    if (!box) throw new Error("no card");

    // Pull far to the right and look before letting go: the card barely follows.
    await page.mouse.move(box.x + box.width / 2, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 240, box.y + 40, { steps: 12 });
    const held = await topCard(page).boundingBox();
    await page.waitForTimeout(150);
    await page.mouse.up();

    expect(held && held.x - box.x).toBeLessThan(70);
    await expectTop(page, SAMPLE_IDS[2]);
    const notice = page.getByTestId("deck-blocked");
    await expect(notice).toContainText("This card can't be merged yet");
    await expect(notice).toContainText("1 QA test failed.");
    await passUndoWindow(page);
    expect(sent).toHaveLength(0);
  });

  test("the Merge button and the right arrow are refused too", async ({ page }) => {
    const sent = recordDecisions(page);
    await goToCard(page, 2);

    await page.getByTestId("action-merge").click();
    await expect(page.getByTestId("deck-blocked")).toContainText("1 QA test failed.");
    await expectTop(page, SAMPLE_IDS[2]);

    await page.keyboard.press("ArrowRight");
    await expectTop(page, SAMPLE_IDS[2]);
    await passUndoWindow(page);
    expect(sent).toHaveLength(0);
  });

  test("checks still running block the merge; a blocked QA test alone does not", async ({ page }) => {
    await goToCard(page, 3);
    await dragCard(page, { dx: 240 });
    await expectTop(page, SAMPLE_IDS[3]);
    await expect(page.getByTestId("deck-blocked")).toContainText("GitHub checks are still running.");
    await expect(page.getByTestId("deck-blocked")).not.toContainText("QA");
  });

  test("a refused card can still be rejected", async ({ page }) => {
    await goToCard(page, 2);
    await dragCard(page, { dx: -220 });
    await page.getByRole("radio", { name: "Too risky" }).click();
    await page.getByTestId("confirm-reject").click();
    await expectTop(page, SAMPLE_IDS[3]);
  });
});

test.describe("later and the empty deck", () => {
  test("Later sets cards aside; the empty deck offers to bring them back", async ({ page }) => {
    await openDeck(page);
    for (let i = 0; i < 5; i++) await page.getByTestId("action-later").click();

    await expect(page.getByTestId("deck-empty")).toContainText("All caught up");
    await expect(page.getByTestId("deck-empty")).toContainText("5 cards set aside for later.");
    await expect(page.getByTestId("action-merge")).toBeDisabled();

    await page.getByTestId("wake-snoozed").click();
    await expectTop(page, SAMPLE_IDS[0]);
  });

  test("a card set aside comes back on its own after 30 minutes", async ({ page }) => {
    await openDeck(page);
    await page.getByTestId("action-later").click();
    await expectTop(page, SAMPLE_IDS[1]);
    await page.clock.fastForward(30 * 60 * 1000 + 500);
    await expectTop(page, SAMPLE_IDS[0]);
  });

  test("deciding every card ends on All caught up", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);

    await page.keyboard.press("ArrowRight"); // clean card
    await page.keyboard.press("ArrowRight"); // clean card
    for (const id of [SAMPLE_IDS[2], SAMPLE_IDS[3]]) {
      await expectTop(page, id);
      await page.keyboard.press("ArrowLeft");
      await page.getByRole("radio", { name: "Not needed right now" }).click();
      await page.getByTestId("confirm-reject").click();
    }
    await expectTop(page, SAMPLE_IDS[4]);
    await page.keyboard.press("ArrowRight");

    await expect(page.getByTestId("deck-empty")).toContainText("All caught up");
    await passUndoWindow(page);
    await expect.poll(() => sent.length).toBe(5);
    expect(sent.map((d) => d.action)).toEqual(["merge", "merge", "reject", "reject", "merge"]);

    // "Start over" only exists for the sample cards.
    await page.getByTestId("reset-demo").click();
    await expectTop(page, SAMPLE_IDS[0]);
  });
});

test.describe("when the network fails", () => {
  test("the card comes back with an explanation", async ({ page }) => {
    await page.route("**/api/demo/decisions", (route) => route.fulfill({ status: 500, body: "{}" }));
    await openDeck(page);
    await page.keyboard.press("ArrowRight");
    await expectTop(page, SAMPLE_IDS[1]);

    await passUndoWindow(page);

    await expectTop(page, SAMPLE_IDS[0]);
    const error = page.getByTestId("deck-error");
    await expect(error).toContainText("Your decision was not sent");
    await expect(error).toContainText("The card is back in your deck.");
    await error.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");
  });

  test("offline: the card comes back too", async ({ page }) => {
    await page.route("**/api/demo/decisions", (route) => route.abort("internetdisconnected"));
    await openDeck(page);
    await page.keyboard.press("ArrowRight");
    await passUndoWindow(page);
    await expectTop(page, SAMPLE_IDS[0]);
    await expect(page.getByTestId("deck-error")).toContainText("We couldn't reach the server.");
  });
});

test.describe("a decision is never lost and never sent twice", () => {
  test("reloading during the undo window keeps the decision and sends it once", async ({ page }) => {
    const sent = recordDecisions(page);
    await openDeck(page);
    await page.keyboard.press("ArrowRight");
    await expectTop(page, SAMPLE_IDS[1]);

    await page.reload();
    // Still decided after the reload, and still waiting for its window to end.
    await expectTop(page, SAMPLE_IDS[1]);
    expect(sent).toHaveLength(0);

    const answered = page.waitForResponse((r) => r.url().endsWith("/api/demo/decisions"));
    await passUndoWindow(page);
    expect((await answered).status()).toBe(200);
    await expect(page.getByTestId("deck-count")).toHaveText("4 cards waiting");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ cardId: SAMPLE_IDS[0], action: "merge" });

    // It stays decided on the next visit, and is not sent again.
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem("buildswipe.deck.v1") ?? "{}").done?.["demo-csv-export"] === "merge",
    );
    await page.reload();
    await expectTop(page, SAMPLE_IDS[1]);
    await passUndoWindow(page);
    await page.waitForTimeout(300);
    expect(sent).toHaveLength(1);
  });

  test("a decision cut off mid-flight is sent again with the same key, so the server can ignore the copy", async ({
    page,
  }) => {
    const sent = recordDecisions(page);
    // The first attempt never gets an answer.
    let calls = 0;
    await page.route("**/api/demo/decisions", async (route) => {
      calls += 1;
      if (calls === 1) return; // left hanging, as if the connection dropped
      await route.continue();
    });
    await openDeck(page);
    await page.keyboard.press("ArrowRight");
    await passUndoWindow(page);
    await expect.poll(() => sent.length).toBe(1);

    await page.reload();
    await expectTop(page, SAMPLE_IDS[1]);
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].id).toBe(sent[0].id);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent[1]).toMatchObject({ cardId: SAMPLE_IDS[0], action: "merge" });
  });
});

test.describe("accessibility of motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("with reduced motion, deciding still works", async ({ page }) => {
    await openDeck(page);
    await dragCard(page, { dx: 220 });
    await expectTop(page, SAMPLE_IDS[1]);
    await page.getByTestId("undo").click();
    await expectTop(page, SAMPLE_IDS[0]);
  });
});
