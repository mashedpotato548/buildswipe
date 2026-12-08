import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  acceptByApi,
  cookieHeader,
  createWorkspaceByApi,
  inviteByApi,
  person,
  sessionFor,
  signIn,
  type Person,
} from "./support/session";

/** Two companies, each with its Admin. Alice (Acme) must get nothing from Globex. */
async function twoCompanies(request: APIRequestContext) {
  const alice = person("alice");
  const bob = person("bob");
  const acme = await createWorkspaceByApi(request, alice, "Acme");
  const globex = await createWorkspaceByApi(request, bob, "Globex");
  return { alice, bob, acme, globex };
}

const as = (who: Person) => ({ headers: cookieHeader(who) });
/** A well-formed set of repository rules (PROMPT_MVP §6.10). */
const RULES = { protectedPaths: [".github/**"], maxDiffLines: 500, mergeMethod: "squash", qaEnabled: true, qaNotes: "", validatorIds: null };

test.describe("isolation between companies (PROMPT_MVP §7)", () => {
  test("another company's pages answer as if they did not exist", async ({ page, context, request, baseURL }) => {
    const { alice, acme, globex } = await twoCompanies(request);
    await signIn(context, alice, baseURL!);
    for (const section of ["", "/deck", "/team", "/settings", "/requests", "/audit"]) {
      await page.goto(`/w/${globex}${section}`);
      await expect(page.getByTestId("not-found"), section).toBeVisible();
      await expect(page.getByTestId("workspace-name")).toHaveCount(0);
    }
    // Exactly what a workspace that does not exist answers.
    await page.goto("/w/no-such-company/team");
    await expect(page.getByTestId("not-found")).toBeVisible();
    // Her own still works.
    await page.goto(`/w/${acme}/team`);
    await expect(page.getByTestId("member")).toHaveCount(1);
  });

  test("another company's members and invitations cannot be read or changed", async ({ browser, request, baseURL }) => {
    const { alice, bob, acme, globex } = await twoCompanies(request);
    const theirInvitation = await inviteByApi(request, bob, globex, "carol@example.com", "validator");

    // Bob's membership id, as only Bob's own screen shows it.
    const bobPage = await sessionFor(browser, bob, baseURL!);
    await bobPage.goto(`/w/${globex}/team`);
    const bobMembership = await bobPage.getByTestId("member").getAttribute("data-member-id");
    expect(bobMembership).toBeTruthy();

    const attempts = [
      // Straight at Globex.
      request.post(`/api/w/${globex}/invitations`, { data: { email: "mole@example.com", role: "admin" }, ...as(alice) }),
      request.delete(`/api/w/${globex}/invitations/${theirInvitation}`, as(alice)),
      request.patch(`/api/w/${globex}/members/${bobMembership}`, { data: { role: "requester" }, ...as(alice) }),
      request.delete(`/api/w/${globex}/members/${bobMembership}`, as(alice)),
      // Through her own workspace, with Globex's ids.
      request.delete(`/api/w/${acme}/invitations/${theirInvitation}`, as(alice)),
      request.patch(`/api/w/${acme}/members/${bobMembership}`, { data: { role: "requester" }, ...as(alice) }),
      request.delete(`/api/w/${acme}/members/${bobMembership}`, as(alice)),
      // An invitation addressed to someone else.
      request.post(`/api/invitations/${theirInvitation}/accept`, as(alice)),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status(), response.url()).toBe(404);
      expect(await response.json()).toEqual({ error: "notFound" });
    }

    // Nothing moved at Globex.
    await bobPage.reload();
    await expect(bobPage.getByTestId("member")).toHaveCount(1);
    await expect(bobPage.getByTestId("member-role")).toHaveValue("admin");
    await expect(bobPage.getByTestId("invitation")).toContainText("carol@example.com");
    await bobPage.context().close();
  });

  test("another company's cards, test recordings and images answer as if they did not exist", async ({ request }) => {
    // With real requests, recordings and images: tests/unit/server/requests.test.ts.
    // Here: the routes themselves give an outsider what they give for a workspace that does not exist.
    const { alice, globex } = await twoCompanies(request);
    const id = "00000000-0000-4000-8000-000000000000";
    for (const slug of [globex, "no-such-company"]) {
      const attempts = [
        request.get(`/api/w/${slug}/requests/${id}/qa`, as(alice)),
        request.get(`/api/w/${slug}/requests/${id}/attachments`, as(alice)),
        request.post(`/api/w/${slug}/requests/${id}/attachments`, { data: { name: "a.png", contentType: "image/png", size: 10 }, ...as(alice) }),
        request.post(`/api/w/${slug}/requests/${id}/attachments/${id}`, as(alice)),
        request.delete(`/api/w/${slug}/requests/${id}/attachments/${id}`, as(alice)),
        // The Validators' deck and its decisions (with real cards: tests/unit/server/cards.test.ts).
        request.get(`/api/w/${slug}/cards`, as(alice)),
        request.post(`/api/w/${slug}/cards/${id}/decision`, { data: { id: "decision-0001", action: "merge", round: 0 }, ...as(alice) }),
        // Step 8: the audit log, its export, demo data and a repository's rules.
        request.get(`/api/w/${slug}/audit`, as(alice)),
        request.get(`/api/w/${slug}/audit/export`, as(alice)),
        request.post(`/api/w/${slug}/demo`, { data: { on: true }, ...as(alice) }),
        request.patch(`/api/w/${slug}/repos/${id}`, { data: RULES, ...as(alice) }),
      ];
      for (const response of await Promise.all(attempts)) {
        expect(response.status(), response.url()).toBe(404);
        expect(await response.json()).toEqual({ error: "notFound" });
      }
    }
  });
});

test.describe("permissions are decided by the server", () => {
  test("a Validator and a Requester cannot manage the team, whatever they send", async ({ request }) => {
    const admin = person("admin");
    const slug = await createWorkspaceByApi(request, admin, "Initech");
    for (const role of ["validator", "requester"] as const) {
      const member = person(role);
      const invitation = await inviteByApi(request, admin, slug, member.email, role);
      await acceptByApi(request, member, invitation);
      const invite = await request.post(`/api/w/${slug}/invitations`, {
        data: { email: "friend@example.com", role: "admin" },
        ...as(member),
      });
      expect(invite.status(), role).toBe(403);
      // A well-formed id of a member that is not theirs to touch.
      const promote = await request.patch(`/api/w/${slug}/members/00000000-0000-4000-8000-000000000000`, {
        data: { role: "admin" },
        ...as(member),
      });
      expect(promote.status(), role).toBe(403);
    }
  });

  test("only the people who review see the deck, and only they decide", async ({ request }) => {
    const admin = person("admin");
    const slug = await createWorkspaceByApi(request, admin, "Hooli");
    const requester = person("requester");
    await acceptByApi(request, requester, await inviteByApi(request, admin, slug, requester.email, "requester"));
    const validator = person("validator");
    await acceptByApi(request, validator, await inviteByApi(request, admin, slug, validator.email, "validator"));
    const id = "00000000-0000-4000-8000-000000000000";
    const decision = { id: "decision-0001", action: "merge", round: 0 };

    // A Requester has no deck and merges nothing, whatever they send.
    expect((await request.get(`/api/w/${slug}/cards`, as(requester))).status()).toBe(403);
    expect((await request.post(`/api/w/${slug}/cards/${id}/decision`, { data: decision, ...as(requester) })).status()).toBe(403);
    // The reviewers get their (empty) deck; a card that does not exist is "not found".
    for (const reviewer of [admin, validator]) {
      const cards = await request.get(`/api/w/${slug}/cards`, as(reviewer));
      expect(await cards.json()).toEqual({ ok: true, cards: [], demo: null });
      expect((await request.post(`/api/w/${slug}/cards/${id}/decision`, { data: decision, ...as(reviewer) })).status()).toBe(404);
    }
    // A decision must say which round of the request it is about, and nothing else.
    expect((await request.post(`/api/w/${slug}/cards/${id}/decision`, { data: { id: "decision-0001", action: "merge" }, ...as(admin) })).status()).toBe(400);
    expect((await request.post(`/api/w/${slug}/cards/${id}/decision`, { data: { ...decision, sha: "abc" }, ...as(admin) })).status()).toBe(400);
  });

  test("the audit log is for Admins and Validators; demo data and a repository's rules are for Admins", async ({ request }) => {
    const admin = person("admin");
    const slug = await createWorkspaceByApi(request, admin, "Pied Piper");
    const requester = person("requester");
    await acceptByApi(request, requester, await inviteByApi(request, admin, slug, requester.email, "requester"));
    const validator = person("validator");
    await acceptByApi(request, validator, await inviteByApi(request, admin, slug, validator.email, "validator"));
    const id = "00000000-0000-4000-8000-000000000000";

    // A Requester reads no log and downloads no export.
    expect((await request.get(`/api/w/${slug}/audit`, as(requester))).status()).toBe(403);
    const refused = await request.get(`/api/w/${slug}/audit/export`, as(requester));
    expect(refused.status()).toBe(403);
    expect(await refused.json()).toEqual({ error: "forbidden" });
    for (const reader of [admin, validator]) {
      const page = (await (await request.get(`/api/w/${slug}/audit`, as(reader))).json()) as { ok: boolean; entries: { action: string }[]; next: string | null };
      expect(page.ok).toBe(true);
      expect(page.entries.map((entry) => entry.action)).toContain("workspace.created");
      const file = await request.get(`/api/w/${slug}/audit/export`, as(reader));
      expect(file.status()).toBe(200);
      expect(file.headers()["content-type"]).toBe("text/csv; charset=utf-8");
      expect(file.headers()["content-disposition"]).toBe(`attachment; filename="buildswipe-audit-${slug}.csv"`);
      expect(file.headers()["cache-control"]).toBe("no-store");
      expect(await file.text()).toContain("\"Created the workspace\"");
    }
    // A cursor that is not ours is refused, never run.
    expect((await request.get(`/api/w/${slug}/audit?before=${encodeURIComponent("' or 1=1 --")}`, as(admin))).status()).toBe(400);
    // The log has no route that writes: it cannot be edited or emptied.
    for (const method of ["post", "put", "patch", "delete"] as const) {
      expect((await request[method](`/api/w/${slug}/audit`, { data: {}, ...as(admin) })).status(), method).toBe(405);
    }

    // Demo data and rules: Admin only, whatever is sent.
    for (const member of [requester, validator]) {
      expect((await request.post(`/api/w/${slug}/demo`, { data: { on: true }, ...as(member) })).status()).toBe(403);
      expect((await request.patch(`/api/w/${slug}/repos/${id}`, { data: RULES, ...as(member) })).status()).toBe(403);
    }
    expect((await (await request.get(`/api/w/${slug}/cards`, as(validator))).json()) as { demo: number | null }).toMatchObject({ demo: null });
    // The Admin: an unknown repository is "not found"; a rule that is not in the list is refused.
    expect((await request.patch(`/api/w/${slug}/repos/${id}`, { data: RULES, ...as(admin) })).status()).toBe(404);
    expect((await request.patch(`/api/w/${slug}/repos/${id}`, { data: { ...RULES, mergeMethod: "force" }, ...as(admin) })).status()).toBe(400);
    expect((await request.patch(`/api/w/${slug}/repos/${id}`, { data: { ...RULES, autoMerge: true }, ...as(admin) })).status()).toBe(400);
    expect((await request.post(`/api/w/${slug}/demo`, { data: { on: "yes" }, ...as(admin) })).status()).toBe(400);
  });

  test("nothing works without signing in", async ({ request }) => {
    const calls = [
      request.post("/api/orgs", { data: { name: "Ghost" } }),
      request.post("/api/w/acme/invitations", { data: { email: "a@example.com", role: "admin" } }),
      request.delete("/api/w/acme/members/00000000-0000-4000-8000-000000000000"),
      request.post("/api/invitations/00000000-0000-4000-8000-000000000000/accept"),
      request.put("/api/me/notifications", { data: { push: true, quietStart: null, quietEnd: null, timeZone: "UTC" } }),
      request.post("/api/me/push-test"),
      request.post("/api/w/acme/github/connect"),
      request.post("/api/w/acme/repos", { data: { grantId: "00000000-0000-4000-8000-000000000000" } }),
      request.get("/api/w/acme/repos/00000000-0000-4000-8000-000000000000"),
      request.delete("/api/w/acme/repos/00000000-0000-4000-8000-000000000000"),
      request.post("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/setup"),
      request.get("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/claude"),
      request.put("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/claude", { data: { secretName: "CLAUDE_TOKEN_X" } }),
      request.post("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/claude/test"),
      request.get("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/preview"),
      request.put("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/preview", { data: { config: {} } }),
      request.put("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/preview/values", { data: { name: "A", value: "b" } }),
      request.delete("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/preview/values", { data: { name: "A" } }),
      request.post("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/preview/analyze", { data: {} }),
      request.post("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/preview/test"),
      request.delete("/api/w/acme/repos/00000000-0000-4000-8000-000000000000/preview/test"),
      request.post("/api/w/acme/previews/00000000-0000-4000-8000-000000000000/enter"),
      request.get("/api/w/acme/requests"),
      request.post("/api/w/acme/requests", { data: { repoId: "00000000-0000-4000-8000-000000000000", text: "Add an export button." } }),
      request.get("/api/w/acme/requests/00000000-0000-4000-8000-000000000000"),
      request.put("/api/w/acme/requests/00000000-0000-4000-8000-000000000000", { data: { spec: {} } }),
      request.post("/api/w/acme/requests/00000000-0000-4000-8000-000000000000", { data: { action: "confirm" } }),
      request.get("/api/w/acme/requests/00000000-0000-4000-8000-000000000000/qa"),
      request.get("/api/w/acme/requests/00000000-0000-4000-8000-000000000000/attachments"),
      request.post("/api/w/acme/requests/00000000-0000-4000-8000-000000000000/attachments", { data: { name: "a.png", contentType: "image/png", size: 10 } }),
      request.post("/api/w/acme/requests/00000000-0000-4000-8000-000000000000/attachments/00000000-0000-4000-8000-000000000000"),
      request.delete("/api/w/acme/requests/00000000-0000-4000-8000-000000000000/attachments/00000000-0000-4000-8000-000000000000"),
      request.get("/api/w/acme/audit"),
      request.get("/api/w/acme/audit/export"),
      request.post("/api/w/acme/demo", { data: { on: true } }),
      request.patch("/api/w/acme/repos/00000000-0000-4000-8000-000000000000", { data: RULES }),
      request.get("/api/w/acme/cards"),
      request.post("/api/w/acme/cards/00000000-0000-4000-8000-000000000000/decision", { data: { id: "decision-0001", action: "merge", round: 0 } }),
      // The doors of our workflow files: a run token, or nothing.
      request.get("/api/runs/context"),
      request.post("/api/runs/result", { data: { version: 1 } }),
      request.get("/api/runs/context", { headers: { authorization: "Bearer not.a-token" } }),
      request.post("/api/runs/publish", { data: { files: ["a.js"], report: "{}" } }),
      request.post("/api/runs/pushed", { data: {} }),
      request.post("/api/runs/tick", { data: {} }),
      request.post("/api/runs/publish", { data: { files: ["a.js"], report: "{}" }, headers: { authorization: "Bearer not.a-token" } }),
      request.post("/api/runs/qa/start", { data: {} }),
      request.post("/api/runs/qa/upload", { data: { index: 0, kind: "video" } }),
      request.post("/api/runs/qa/result", { data: { criteria: [] } }),
      request.post("/api/runs/qa/result", { data: { criteria: [] }, headers: { authorization: "Bearer not.a-token" } }),
    ];
    for (const response of await Promise.all(calls)) expect(response.status(), response.url()).toBe(401);
    // The return from GitHub is a navigation: signed out, it leads to the sign-in page and does nothing.
    const back = await request.get("/api/github/callback?code=abcdefghijklmnop", { maxRedirects: 0 });
    expect(back.status()).toBe(303);
    expect(new URL(back.headers().location!).pathname).toBe("/sign-in");
  });

  test("a forged or tampered session is a signed-out visitor", async ({ request }) => {
    const real = person("real");
    const [payload] = real.cookie.split(".");
    const forged = { headers: { cookie: `bs_test_session=${payload}.${"A".repeat(43)}` } };
    expect((await request.post("/api/orgs", { data: { name: "Forged" }, ...forged })).status()).toBe(401);
  });

  test("a request sent from another site is refused", async ({ request }) => {
    const admin = person("admin");
    const response = await request.post("/api/orgs", {
      data: { name: "From elsewhere" },
      headers: { ...cookieHeader(admin), origin: "https://evil.example" },
    });
    expect(response.status()).toBe(403);
  });

  test("unknown fields and wrong shapes are refused", async ({ request }) => {
    const admin = person("admin");
    const slug = await createWorkspaceByApi(request, admin, "Shapes");
    const bad = [
      request.post("/api/orgs", { data: { name: "x", owner: "someone-else" }, ...as(admin) }),
      request.post(`/api/w/${slug}/invitations`, { data: { email: "a@example.com", role: "owner" }, ...as(admin) }),
      request.post(`/api/w/${slug}/invitations`, { data: { email: "not-an-email", role: "admin" }, ...as(admin) }),
      request.put("/api/me/notifications", { data: { push: true, quietStart: 2000, quietEnd: 10, timeZone: "UTC" }, ...as(admin) }),
      request.put("/api/me/notifications", { data: { push: true, quietStart: 60, quietEnd: 120, timeZone: "Mars/Olympus" }, ...as(admin) }),
      request.post("/api/me/push-subscriptions", {
        // Our server must never be made to call an address chosen by a user.
        data: { endpoint: "https://internal.example/hook", keys: { p256dh: "abc", auth: "def" } },
        ...as(admin),
      }),
    ];
    for (const response of await Promise.all(bad)) expect(response.status(), response.url()).toBe(400);
  });
});

test.describe("no Claude credential passes through the app (PROMPT_MVP §5.1, §7)", () => {
  const token = `sk-ant-oat01-${"Ab3_".repeat(12)}`;

  test("every route that accepts input refuses a value shaped like a Claude token", async ({ request }) => {
    const admin = person("admin");
    const slug = await createWorkspaceByApi(request, admin, "Guarded");
    const id = "00000000-0000-4000-8000-000000000000";
    const targets: Array<[method: "post" | "put" | "patch" | "delete", path: string]> = [
      ["post", "/api/orgs"],
      ["post", `/api/w/${slug}/invitations`],
      ["delete", `/api/w/${slug}/invitations/${id}`],
      ["patch", `/api/w/${slug}/members/${id}`],
      ["delete", `/api/w/${slug}/members/${id}`],
      ["post", `/api/invitations/${id}/accept`],
      ["put", "/api/me/notifications"],
      ["post", "/api/me/push-subscriptions"],
      ["delete", "/api/me/push-subscriptions"],
      ["post", "/api/me/push-test"],
      ["post", `/api/w/${slug}/github/connect`],
      ["post", `/api/w/${slug}/repos`],
      ["delete", `/api/w/${slug}/repos/${id}`],
      ["post", `/api/w/${slug}/repos/${id}/setup`],
      ["put", `/api/w/${slug}/repos/${id}/claude`],
      ["post", `/api/w/${slug}/repos/${id}/claude/test`],
      ["post", "/api/setup/github-app"],
      ["put", `/api/w/${slug}/repos/${id}/preview`],
      ["put", `/api/w/${slug}/repos/${id}/preview/values`],
      ["delete", `/api/w/${slug}/repos/${id}/preview/values`],
      ["post", `/api/w/${slug}/repos/${id}/preview/analyze`],
      ["post", `/api/w/${slug}/repos/${id}/preview/test`],
      ["delete", `/api/w/${slug}/repos/${id}/preview/test`],
      ["post", `/api/w/${slug}/previews/${id}/enter`],
      ["post", "/api/runs/result"],
      ["post", `/api/w/${slug}/requests`],
      ["put", `/api/w/${slug}/requests/${id}`],
      ["post", `/api/w/${slug}/requests/${id}`],
      ["post", "/api/runs/publish"],
      ["post", "/api/runs/pushed"],
      ["post", "/api/runs/tick"],
      ["post", "/api/runs/qa/start"],
      ["post", "/api/runs/qa/upload"],
      ["post", "/api/runs/qa/result"],
      ["post", `/api/w/${slug}/requests/${id}/attachments`],
      ["post", `/api/w/${slug}/requests/${id}/attachments/${id}`],
      ["delete", `/api/w/${slug}/requests/${id}/attachments/${id}`],
      ["post", `/api/w/${slug}/cards/${id}/decision`],
      ["patch", `/api/w/${slug}/repos/${id}`],
      ["post", `/api/w/${slug}/demo`],
    ];
    for (const [method, path] of targets) {
      // In a field the route knows, and hidden deep in one it does not.
      for (const data of [
        { name: token, email: token, endpoint: token, secretName: token, code: token, value: token, config: { start: token } },
        { note: { deep: [`key: ${token}`] } },
      ]) {
        const response = await request[method](path, { data, ...as(admin) });
        expect(response.status(), `${method} ${path}`).toBe(422);
        expect(await response.json()).toEqual({ error: "credentialRejected" });
      }
      // Signed out, the answer is the same: the value is refused before anything else.
      expect((await request[method](path, { data: { name: token } })).status(), `${method} ${path}`).toBe(422);
    }
  });

  test("the two doors that are not forms let no token in either", async ({ request }) => {
    const admin = person("admin");
    // The return from GitHub: a token in the address is dropped before anything is read.
    const back = await request.get(`/api/github/callback?code=${token}&state=${token}`, { maxRedirects: 0, ...as(admin) });
    expect(back.status()).toBe(303);
    expect(back.headers().location).not.toContain("sk-ant");
    // GitHub's webhooks: without GitHub's signature nothing is read at all.
    const hook = await request.post("/api/webhooks/github", {
      data: { action: "opened", pull_request: { body: token } },
      headers: { "x-github-event": "pull_request", "x-github-delivery": "forged-1" },
    });
    expect(hook.status()).toBe(401);
  });

  test("the workspace name field refuses a token in the interface too", async ({ page, context, baseURL }) => {
    await signIn(context, person("pasting"), baseURL!);
    await page.goto("/welcome");
    await page.getByTestId("workspace-name-input").fill(token.slice(0, 60));
    await page.getByTestId("create-workspace").click();
    await expect(page.getByText("This looks like a Claude key. Never paste one into BuildSwipe.")).toBeVisible();
    await expect(page).toHaveURL(/\/welcome$/);
  });
});
