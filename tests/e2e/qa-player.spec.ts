import { expect, test } from "@playwright/test";
import { SAMPLE_IDS, expectTop, openDeck, topCard } from "./helpers";

async function openPlayerOnCard(page: import("@playwright/test").Page, index: number) {
  await openDeck(page);
  for (let i = 0; i < index; i++) await page.keyboard.press("l");
  await expectTop(page, SAMPLE_IDS[index]);
  await topCard(page).getByTestId("open-qa").click();
  await expect(page.getByTestId("qa-player")).toBeVisible();
}

const currentTime = (page: import("@playwright/test").Page) =>
  page.getByTestId("qa-video").evaluate((v) => (v as HTMLVideoElement).currentTime);
const isPaused = (page: import("@playwright/test").Page) =>
  page.getByTestId("qa-video").evaluate((v) => (v as HTMLVideoElement).paused);

test.describe("QA player", () => {
  test("opens from the QA score with one tab per criterion and plays the recording", async ({ page }) => {
    await openPlayerOnCard(page, 0);

    await expect(page.getByTestId("qa-tab")).toHaveCount(3);
    await expect(page.getByTestId("qa-criterion")).toHaveText(
      "An Export CSV button is visible on the Customers page.",
    );
    // It starts on its own and time moves forward.
    await expect.poll(() => currentTime(page)).toBeGreaterThan(0.3);
    expect(await isPaused(page)).toBe(false);
  });

  test("failures come first, with the reason and a progress line in the result's colour", async ({ page }) => {
    await openPlayerOnCard(page, 2);

    const tabs = page.getByTestId("qa-tab");
    await expect(tabs.nth(0)).toHaveAttribute("data-result", "failed");
    await expect(tabs.nth(1)).toHaveAttribute("data-result", "passed");
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("qa-criterion")).toHaveText("A discount above 100% shows an error.");
    await expect(page.getByTestId("qa-reason")).toContainText("The total went negative");
    await expect(page.getByTestId("qa-progress")).toHaveAttribute("data-result", "failed");
  });

  test("a blocked test shows why it could not run", async ({ page }) => {
    await openPlayerOnCard(page, 3);
    await expect(page.getByTestId("qa-tab").nth(0)).toHaveAttribute("data-result", "blocked");
    await expect(page.getByTestId("qa-reason")).toHaveText(
      "Could not sign in: the login page never finished loading.",
    );
  });

  test("a tap on the picture pauses and plays", async ({ page }) => {
    await openPlayerOnCard(page, 0);
    await expect.poll(() => isPaused(page)).toBe(false);

    await page.getByTestId("qa-stage").click();
    await expect.poll(() => isPaused(page)).toBe(true);
    await expect(page.getByTestId("qa-toggle")).toHaveText("Play");

    await page.getByTestId("qa-stage").click();
    await expect.poll(() => isPaused(page)).toBe(false);
    await expect(page.getByTestId("qa-toggle")).toHaveText("Pause");
  });

  test("next and previous move between criteria; tabs jump straight to one", async ({ page }) => {
    await openPlayerOnCard(page, 0);
    await expect(page.getByTestId("qa-previous")).toBeDisabled();

    await page.getByTestId("qa-next").click();
    await expect(page.getByTestId("qa-criterion")).toHaveText(
      "Clicking it downloads customers.csv with every customer.",
    );
    await expect(page.getByTestId("qa-video")).toHaveAttribute("src", /csv-download\.mp4$/);

    await page.getByTestId("qa-tab").nth(2).click();
    await expect(page.getByTestId("qa-criterion")).toContainText("With a search filter");
    await expect(page.getByTestId("qa-next")).toBeDisabled();

    await page.getByTestId("qa-previous").click();
    await expect(page.getByTestId("qa-video")).toHaveAttribute("src", /csv-download\.mp4$/);
  });

  test("steps are timestamped and jump the recording to that moment", async ({ page }) => {
    await openPlayerOnCard(page, 0);
    const steps = page.getByTestId("qa-step");
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText("0:00");
    await expect(steps.nth(0)).toContainText("Open the Customers page");

    await page.getByTestId("qa-stage").click(); // pause
    await steps.nth(2).click();
    await expect.poll(() => currentTime(page)).toBeGreaterThan(2.5);
    await expect(steps.nth(2)).toHaveAttribute("aria-current", "step");
  });

  test("closing returns to the same card, untouched", async ({ page }) => {
    await openPlayerOnCard(page, 0);
    await page.getByTestId("qa-close").click();
    await expect(page.getByTestId("qa-player")).toBeHidden();
    await expectTop(page, SAMPLE_IDS[0]);
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");
  });

  test("deck shortcuts are off while the player is open", async ({ page }) => {
    await openPlayerOnCard(page, 0);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("l");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("qa-player")).toBeHidden();
    await expectTop(page, SAMPLE_IDS[0]);
    await expect(page.getByTestId("deck-count")).toHaveText("5 cards waiting");
  });

  test("the files list unfolds from the card", async ({ page }) => {
    await openDeck(page);
    await topCard(page).getByTestId("show-files").click();
    const sheet = page.getByRole("dialog", { name: "Changed files" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("listitem")).toHaveCount(4);
    await expect(sheet).toContainText("src/app/customers/export-button.tsx");
  });
});
