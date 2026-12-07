import { expect, test } from "@playwright/test";
import {
  acceptByApi,
  createWorkspace,
  createWorkspaceByApi,
  inviteByApi,
  person,
  sessionFor,
  signIn,
} from "./support/session";

test.describe("front door", () => {
  test("a visitor sees how to sign in and can open the sample deck", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "BuildSwipe" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toBeVisible();
    await page.getByRole("link", { name: "See a sample deck" }).click();
    await expect(page).toHaveURL(/\/sample$/);
  });

  test("workspace pages send a visitor to sign in", async ({ page }) => {
    await page.goto("/w/acme/team");
    await expect(page).toHaveURL(/\/sign-in/);
    await page.goto("/welcome");
    await expect(page).toHaveURL(/\/sign-in/);
    await page.goto("/deck");
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe("workspace", () => {
  test("someone new creates a workspace and becomes its Admin", async ({ page, context, baseURL }) => {
    const founder = person("founder");
    await signIn(context, founder, baseURL!);

    await page.goto("/");
    await expect(page).toHaveURL(/\/welcome$/);
    const slug = await createWorkspace(page, "Acme CRM");
    expect(slug).toMatch(/^acme-crm/);

    await expect(page.getByTestId("workspace-name")).toHaveText("Acme CRM");
    // An Admin can go everywhere.
    for (const section of ["deck", "requests", "team", "settings"]) {
      await expect(page.getByTestId(`nav-${section}`)).toBeVisible();
    }
    await page.getByTestId("nav-team").click();
    const me = page.getByTestId("member");
    await expect(me).toHaveCount(1);
    await expect(me).toContainText(founder.email);
    await expect(me.getByTestId("member-role")).toHaveValue("admin");

    // The app icon's address now leads to this workspace's deck.
    await page.goto("/deck");
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/deck$`));
  });

  test("an invited colleague joins with the role chosen by the Admin", async ({ page, context, browser, baseURL }) => {
    const admin = person("admin");
    const sara = person("sara");
    await signIn(context, admin, baseURL!);
    const slug = await createWorkspace(page, "Globex");

    await page.getByTestId("nav-team").click();
    await page.getByTestId("invite-open").click();
    await page.getByTestId("invite-email").fill(`  ${sara.email.toUpperCase()} `);
    await page.getByTestId("invite-role-validator").check();
    await page.getByTestId("invite-send").click();
    await expect(page.getByTestId("team-invited")).toContainText(sara.email);
    const pending = page.getByTestId("invitation");
    await expect(pending).toHaveCount(1);
    await expect(pending).toContainText("Validator");

    // Sara signs in with that address and finds the invitation waiting.
    const saraPage = await sessionFor(browser, sara, baseURL!);
    await saraPage.goto("/");
    await expect(saraPage).toHaveURL(/\/welcome$/);
    await expect(saraPage.getByTestId("received-invitations")).toContainText("Globex");
    await expect(saraPage.getByTestId("received-invitations")).toContainText("As Validator");
    await saraPage.getByTestId("join").click();
    await expect(saraPage).toHaveURL(new RegExp(`/w/${slug}/settings$`));

    // A Validator reviews the deck but does not create requests or manage the team.
    await expect(saraPage.getByTestId("nav-deck")).toBeVisible();
    await expect(saraPage.getByTestId("nav-requests")).toHaveCount(0);
    await saraPage.getByTestId("nav-team").click();
    await expect(saraPage.getByTestId("member")).toHaveCount(2);
    await expect(saraPage.getByTestId("invite-open")).toHaveCount(0);
    await expect(saraPage.getByTestId("member-role")).toHaveCount(0);
    await expect(saraPage.getByTestId("member-remove")).toHaveCount(0);

    // The Admin sees her as a member; the invitation is used up.
    await page.reload();
    await expect(page.getByTestId("member")).toHaveCount(2);
    await expect(page.getByTestId("invitation")).toHaveCount(0);
    await saraPage.context().close();
  });

  test("changing a role takes effect at once, and so does removal", async ({ page, context, browser, request, baseURL }) => {
    const admin = person("admin");
    const omar = person("omar");
    await signIn(context, admin, baseURL!);
    const slug = await createWorkspaceByApi(request, admin, "Initech");
    await acceptByApi(request, omar, await inviteByApi(request, admin, slug, omar.email, "validator"));

    const omarPage = await sessionFor(browser, omar, baseURL!);
    await omarPage.goto(`/w/${slug}`);
    await expect(omarPage).toHaveURL(new RegExp(`/w/${slug}/deck$`));

    await page.goto(`/w/${slug}/team`);
    const omarRow = page.getByTestId("member").filter({ hasText: omar.email });
    await omarRow.getByTestId("member-role").selectOption("requester");
    await expect(omarRow.getByTestId("member-role")).toHaveValue("requester");

    // As a Requester, Omar has no deck any more.
    await omarPage.goto(`/w/${slug}/deck`);
    await expect(omarPage.getByTestId("not-found")).toBeVisible();
    await omarPage.goto(`/w/${slug}`);
    await expect(omarPage).toHaveURL(new RegExp(`/w/${slug}/requests$`));
    await expect(omarPage.getByText("No requests yet")).toBeVisible();

    await omarRow.getByTestId("member-remove").click();
    await page.getByTestId("confirm-remove").click();
    await expect(page.getByTestId("member")).toHaveCount(1);

    await omarPage.goto(`/w/${slug}/team`);
    await expect(omarPage.getByTestId("not-found")).toBeVisible();
    await omarPage.goto("/");
    await expect(omarPage).toHaveURL(/\/welcome$/);
    await omarPage.context().close();
  });

  test("the last Admin cannot step down, and an invitation can be revoked", async ({ page, context, request, baseURL }) => {
    const admin = person("admin");
    await signIn(context, admin, baseURL!);
    const slug = await createWorkspaceByApi(request, admin, "Hooli");
    await inviteByApi(request, admin, slug, "late@example.com", "requester");

    await page.goto(`/w/${slug}/team`);
    await page.getByTestId("member-role").selectOption("validator");
    await expect(page.getByTestId("team-error")).toHaveText("A workspace needs at least one Admin.");
    await expect(page.getByTestId("member-role")).toHaveValue("admin");

    await page.getByTestId("invitation-revoke").click();
    await expect(page.getByTestId("invitation")).toHaveCount(0);
  });

  test("the deck's waiting count follows you across the app", async ({ page, context, request, baseURL }) => {
    const admin = person("admin");
    await signIn(context, admin, baseURL!);
    const slug = await createWorkspaceByApi(request, admin, "Umbrella");

    await page.goto(`/w/${slug}/deck`);
    await expect(page.getByTestId("pending-count")).toHaveText("5");
    await page.getByTestId("action-merge").click();
    await expect(page.getByTestId("pending-count")).toHaveText("4");
    await page.getByTestId("nav-team").click();
    await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
    await expect(page.getByTestId("pending-count")).toHaveText("4");
    // The deck screen still never scrolls, bar included.
    await page.getByTestId("nav-deck").click();
    await expect(page.getByTestId("deck-card").first()).toBeVisible();
    const overflows = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);
    expect(overflows).toBe(false);
  });
});
