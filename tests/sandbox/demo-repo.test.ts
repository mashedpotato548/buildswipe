import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PreviewConfig } from "@/features/preview/config";
import type { Db } from "@/server/db/types";
import { createLocalSandbox } from "@/server/sandbox/local";
import { completeConnect, startConnect } from "@/server/services/github-connect";
import { savePreviewConfig } from "@/server/services/preview-config";
import { enterPreview, getTestPreview, startTestPreview, stopPreview } from "@/server/services/previews";
import { connectRepo, listRepoChoices } from "@/server/services/repos";
import { requireScope } from "@/server/tenant";
import { authorizeAs, fakeGitHub } from "../support/github";
import { addLocalRepo, freePort, localSandboxRoot, sandboxEnv } from "../support/local-sandbox";
import { createTestDb, twoCompanies } from "../support/test-db";

/**
 * The whole "Test preview" on the demo customer application (demo-repo/):
 * npm ci, a real PostgreSQL, migrations, seed, production build, start,
 * health, then the gate. Several minutes and needs the npm registry, so it
 * is not part of `npm run check`: run it with `npm run test:sandbox`.
 */
describe("the demo repository in a sandbox", () => {
  const local = localSandboxRoot();
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    vi.stubEnv("APP_SECRET", "unit-test-app-secret-unit-test-app-secret");
    ({ db, close } = await createTestDb());
    addLocalRepo(local.root, "alice-gh/buildswipe-demo", path.resolve(__dirname, "../../demo-repo"));
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    local.cleanup();
    await close();
  });

  it("installs, migrates, seeds, builds, starts and answers behind the gate", async () => {
    const { fake, github } = fakeGitHub();
    const world = await twoCompanies(db);
    const acme = await requireScope(db, world.alice, world.acme.slug);
    fake.addAccount({ login: "alice-gh", repos: [{ name: "buildswipe-demo" }] });
    const { url, intent } = startConnect(github, acme);
    await completeConnect(db, github, world.alice, { ...(await authorizeAs(fake, "alice-gh", url)), intent });
    const [choice] = await listRepoChoices(db, acme);
    const repo = await connectRepo(db, acme, choice!.grantId);
    const deps = { github, sandbox: createLocalSandbox(local.root, sandboxEnv()) };

    // What the configuration agent is expected to propose for this repository.
    const config: PreviewConfig = {
      version: 1,
      supported: true,
      unsupportedReason: "",
      runtime: "node",
      runtimeVersion: "22",
      workdir: ".",
      install: "npm ci",
      setup: ["npm run db:migrate", "npm run db:seed"],
      build: "npm run build",
      start: "npm start",
      port: await freePort(),
      healthPath: "/api/health",
      services: ["postgres"],
      env: [
        { name: "DATABASE_URL", source: "generated", generator: "database_url", note: "" },
        { name: "SESSION_SECRET", source: "generated", generator: "random_secret", note: "" },
        { name: "PORT", source: "generated", generator: "port", note: "" },
      ],
    };
    await savePreviewConfig(db, acme, repo.id, config);
    await startTestPreview(db, deps, acme, repo.id);

    let view = await getTestPreview(db, deps, acme, repo.id);
    const seen: string[] = [];
    for (let attempt = 0; attempt < 600 && view?.status === "starting"; attempt += 1) {
      const running = view.steps.find((step) => step.state === "running")?.phase;
      if (running && seen.at(-1) !== running) seen.push(running);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      view = await getTestPreview(db, deps, acme, repo.id);
    }
    const logs = Object.fromEntries((view?.logs ?? []).map((log) => [log.phase, log.text]));
    console.log("phases seen:", seen.join(" → "));
    for (const [phase, text] of Object.entries(logs)) console.log(`--- ${phase} ---\n${text.slice(-600)}`);
    expect(view?.status, JSON.stringify(logs).slice(-2000)).toBe("ready");
    expect(logs.services).toContain("PostgreSQL is ready.");

    const entry = await enterPreview(db, deps, acme, view!.id);
    if (entry.state !== "open") throw new Error("expected an entry link");
    const origin = new URL(entry.url).origin;
    expect((await fetch(`${origin}/`, { redirect: "manual" })).status).toBe(401);
    const entered = await fetch(entry.url, { redirect: "manual" });
    const cookie = entered.headers.get("set-cookie")!.split(";")[0]!;
    const home = await fetch(`${origin}/`, { headers: { cookie } });
    const html = await home.text();
    console.log("home page:", home.status, html.match(/<title>([^<]*)<\/title>/)?.[1]);
    expect(home.status).toBe(200);
    expect(html).toContain("Atlas");

    await stopPreview(db, deps, acme, view!.id);
  }, 900_000);
});
