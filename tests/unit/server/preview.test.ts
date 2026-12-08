import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { GATE_COOKIE } from "@/features/preview/gate-source";
import { previewConfigs, previews, previewValues } from "@/server/db/schema";
import type { Db } from "@/server/db/types";
import { AppError } from "@/server/errors";
import type { GitHub } from "@/server/github/client";
import { RATE_RULES } from "@/server/rate-limit";
import { createLocalSandbox } from "@/server/sandbox/local";
import type { SandboxProvider } from "@/server/sandbox/types";
import { completeConnect, startConnect } from "@/server/services/github-connect";
import { acceptInvitation, inviteMember } from "@/server/services/invitations";
import {
  decryptValues,
  getPreviewSetup,
  removePreviewValue,
  savePreviewConfig,
  setPreviewValue,
} from "@/server/services/preview-config";
import {
  enterPreview,
  getTestPreview,
  MAX_ACTIVE_SANDBOXES,
  startTestPreview,
  stopPreview,
  type PreviewDeps,
  type PreviewView,
} from "@/server/services/previews";
import { connectRepo, listRepoChoices, type Repo } from "@/server/services/repos";
import { requireScope, type Scope, type Viewer } from "@/server/tenant";
import type { FakeGitHub } from "../../support/fake-github.mjs";
import { authorizeAs, fakeGitHub } from "../../support/github";
import { addLocalRepo, freePort, localSandboxRoot, sandboxEnv, tinyConfig } from "../../support/local-sandbox";
import { addUser, createTestDb, twoCompanies } from "../../support/test-db";

const code = (error: unknown) => (error instanceof AppError ? error.code : error);
const rejectsWith = (expected: string) => (error: unknown) => code(error) === expected;
const TEST_TOKEN = "pk_test_4242424242424242";

/**
 * These tests run a real (tiny) application through the local stand-in
 * sandbox: real processes, the real scripts we generate, the real gate.
 * What they cannot prove is E2B itself; see docs/JOURNAL.md.
 */
describe("preview of a repository", () => {
  let db: Db;
  let close: () => Promise<void>;
  let fake: FakeGitHub;
  let github: GitHub;
  let world: Awaited<ReturnType<typeof twoCompanies>>;
  let acme: Scope;
  let globex: Scope;
  let sandbox: SandboxProvider;
  let deps: PreviewDeps;
  let repo: Repo;
  let port: number;
  const local = localSandboxRoot();

  beforeAll(() => {
    addLocalRepo(local.root, "alice-gh/shop");
    addLocalRepo(local.root, "bob-gh/erp");
  });
  afterAll(() => local.cleanup());

  async function connect(viewer: Viewer, scope: Scope, login: string, fullName: string) {
    const { url, intent } = startConnect(github, scope);
    await completeConnect(db, github, viewer, { ...(await authorizeAs(fake, login, url)), intent });
    const choice = (await listRepoChoices(db, scope)).find((candidate) => candidate.fullName === fullName);
    if (!choice) throw new Error(`no grant for ${fullName}`);
    return connectRepo(db, scope, choice.grantId);
  }

  beforeEach(async () => {
    vi.stubEnv("APP_SECRET", "unit-test-app-secret-unit-test-app-secret");
    vi.stubEnv("APP_URL", "https://app.test");
    ({ db, close } = await createTestDb());
    ({ fake, github } = fakeGitHub());
    world = await twoCompanies(db);
    acme = await requireScope(db, world.alice, world.acme.slug);
    globex = await requireScope(db, world.bob, world.globex.slug);
    sandbox = createLocalSandbox(local.root, sandboxEnv());
    deps = { github, sandbox };
    fake.addAccount({ login: "alice-gh", repos: [{ name: "shop" }] });
    repo = await connect(world.alice, acme, "alice-gh", "alice-gh/shop");
    port = await freePort();
  });
  afterEach(async () => {
    const live = await db.select().from(previews);
    for (const preview of live) if (preview.sandboxId) await sandbox.kill(preview.sandboxId).catch(() => undefined);
    vi.unstubAllEnvs();
    await close();
  });

  async function configured(overrides: Parameters<typeof tinyConfig>[1] = {}) {
    await savePreviewConfig(db, acme, repo.id, tinyConfig(port, overrides));
    return setPreviewValue(db, acme, repo.id, { name: "API_TOKEN", value: TEST_TOKEN });
  }

  /** What the screen does: look again until the preview has settled. */
  async function settle(scope = acme, repoId = repo.id): Promise<PreviewView> {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      const view = await getTestPreview(db, deps, scope, repoId);
      if (view && view.status !== "starting") return view;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("the preview never settled");
  }

  async function addMember(role: "validator" | "requester") {
    const person = await addUser(db, `${role}-${Math.random().toString(36).slice(2, 8)}`);
    const invitation = await inviteMember(db, acme, { email: person.email, role });
    await acceptInvitation(db, person, invitation.id);
    return requireScope(db, person, acme.orgSlug);
  }

  describe("test values", () => {
    it("are encrypted, tied to their repository, and never handed back", async () => {
      const setup = await configured();
      expect(setup.valuesSet).toEqual(["API_TOKEN"]);
      expect(setup.missing).toEqual([]);
      expect(JSON.stringify(setup)).not.toContain(TEST_TOKEN);
      expect(JSON.stringify(await getPreviewSetup(db, acme, repo.id))).not.toContain(TEST_TOKEN);

      const [stored] = await db.select().from(previewValues);
      expect(stored!.ciphertext).not.toContain(TEST_TOKEN);
      expect((await decryptValues(db, repo)).get("API_TOKEN")).toBe(TEST_TOKEN);

      // The same ciphertext under another name, or in another repository, opens nothing.
      await db.update(previewValues).set({ name: "OTHER" }).where(eq(previewValues.id, stored!.id));
      expect((await decryptValues(db, repo)).size).toBe(0);
    });

    it("accepts a value only for a variable the configuration asks for", async () => {
      await configured();
      await expect(setPreviewValue(db, acme, repo.id, { name: "SESSION_SECRET", value: "x" })).rejects.toSatisfy(rejectsWith("invalid"));
      await expect(setPreviewValue(db, acme, repo.id, { name: "NOT_THERE", value: "x" })).rejects.toSatisfy(rejectsWith("invalid"));
      await expect(setPreviewValue(db, acme, repo.id, { name: "API_TOKEN", value: "two\nlines" })).rejects.toSatisfy(rejectsWith("invalid"));
    });

    it("deletes a value once the configuration no longer asks for it", async () => {
      await configured();
      const env = tinyConfig(port).env.filter((variable) => variable.name !== "API_TOKEN");
      const setup = await savePreviewConfig(db, acme, repo.id, tinyConfig(port, { env }));
      expect(setup.valuesSet).toEqual([]);
      expect(await db.select().from(previewValues)).toHaveLength(0);
    });

    it("can be removed, which voids the last test", async () => {
      await configured();
      await db.update(previewConfigs).set({ testedAt: new Date(), healthy: true });
      const setup = await removePreviewValue(db, acme, repo.id, "API_TOKEN");
      expect(setup.missing).toEqual(["API_TOKEN"]);
      expect(setup.tested).toBeNull();
    });

    it("refuses a configuration that is not exactly the expected shape", async () => {
      await expect(savePreviewConfig(db, acme, repo.id, { ...tinyConfig(port), extra: true })).rejects.toSatisfy(rejectsWith("invalid"));
      await expect(savePreviewConfig(db, acme, repo.id, tinyConfig(port, { start: "node a.js\nrm -rf /" }))).rejects.toSatisfy(rejectsWith("invalid"));
      await expect(savePreviewConfig(db, acme, repo.id, tinyConfig(port, { workdir: "../.." }))).rejects.toSatisfy(rejectsWith("invalid"));
    });
  });

  describe("Test preview", () => {
    it("runs the default branch, masks secrets in the logs, and opens only through the gate", async () => {
      await configured();
      const started = await startTestPreview(db, deps, acme, repo.id);
      expect(started.status).toBe("starting");
      const view = await settle();
      expect(view.status, JSON.stringify(view.logs)).toBe("ready");
      expect(view.steps.map((step) => `${step.phase}:${step.state}`)).toEqual([
        "sandbox:done",
        "code:done",
        "services:done",
        "install:skipped",
        "setup:done",
        "build:skipped",
        "start:done",
        "health:done",
      ]);
      const log = (phase: string) => view.logs.find((entry) => entry.phase === phase)?.text ?? "";
      expect(log("code")).toContain("Checked out");
      expect(log("setup")).toContain("Seeded 3 rows.");
      // The application printed its token. What we keep and show has it masked.
      expect(log("start")).toContain("Starting with token •••");
      expect(JSON.stringify(view)).not.toContain(TEST_TOKEN);

      const setup = await getPreviewSetup(db, acme, repo.id);
      expect(setup.tested?.healthy).toBe(true);

      // The gate: the address alone opens nothing.
      const entry = await enterPreview(db, deps, acme, view.id);
      if (entry.state !== "open") throw new Error("expected an entry link");
      const origin = new URL(entry.url).origin;
      const closed = await fetch(`${origin}/env`, { redirect: "manual" });
      expect(closed.status).toBe(401);
      expect(closed.headers.get("x-robots-tag")).toContain("noindex");
      expect(await closed.text()).not.toContain("Tiny app");

      // With the one-time link: a cookie for this preview, then the application.
      const entered = await fetch(entry.url, { redirect: "manual" });
      expect(entered.status).toBe(302);
      expect(entered.headers.get("location")).toBe("/");
      const cookie = entered.headers.get("set-cookie")!.split(";")[0]!;
      expect(cookie.startsWith(`${GATE_COOKIE}=`)).toBe(true);
      expect(entered.headers.get("set-cookie")).toContain("HttpOnly");
      const page = await fetch(`${origin}/`, { headers: { cookie } });
      expect(await page.text()).toContain("Tiny app is running");
      expect(page.headers.get("x-robots-tag")).toContain("noindex");

      // The link works once.
      expect((await fetch(entry.url, { redirect: "manual" })).status).toBe(401);
      // A cookie signed with another key is refused.
      expect((await fetch(`${origin}/`, { headers: { cookie: `${GATE_COOKIE}=9999999999.forged` } })).status).toBe(401);

      // What the application received: its own configuration, and nothing of ours.
      const seen = (await (await fetch(`${origin}/env`, { headers: { cookie: `${cookie}; theme=dark` } })).json()) as {
        names: string[];
        mode: string;
        seeded: boolean;
        cookie: string | null;
        secretLength: number;
        publicUrl: string;
      };
      expect(seen.mode).toBe("preview");
      expect(seen.seeded).toBe(true);
      expect(seen.secretLength).toBeGreaterThanOrEqual(32);
      expect(seen.publicUrl).toBe(origin);
      expect(seen.names).toEqual(expect.arrayContaining(["API_TOKEN", "APP_MODE", "PORT", "PUBLIC_URL", "SESSION_SECRET"]));
      expect(seen.names).not.toContain("ANALYTICS_KEY");
      for (const ours of ["APP_SECRET", "APP_URL", "DATABASE_URL", "BS_GIT_AUTH", "BS_GATE_KEY_FILE", "GITHUB_APP_PRIVATE_KEY", "E2B_API_KEY"]) {
        expect(seen.names, ours).not.toContain(ours);
      }
      // The gate's own cookie stays at the gate; the application's cookies pass.
      expect(seen.cookie).toBe("theme=dark");

      // The application itself cannot be reached around the gate from outside the sandbox in production;
      // locally it shares our loopback, so here we only check that stopping ends everything.
      const [row] = await db.select().from(previews);
      const box = path.join(local.root, "boxes", row!.sandboxId!);
      expect(existsSync(box)).toBe(true);
      await stopPreview(db, deps, acme, view.id);
      expect(existsSync(box)).toBe(false);
      await expect(fetch(`${origin}/`)).rejects.toThrow();
      await expect(fetch(`http://127.0.0.1:${port}/api/health`)).rejects.toThrow();
      expect(await enterPreview(db, deps, acme, view.id)).toEqual({ state: "gone" });
    }, 90_000);

    it("reports which step failed, keeps its log, and frees the sandbox", async () => {
      const env = tinyConfig(port).env.map((variable) => (variable.name === "APP_MODE" ? { ...variable, value: "crash" } : variable));
      await configured({ env });
      await startTestPreview(db, deps, acme, repo.id);
      const view = await settle();
      expect(view.status).toBe("failed");
      expect(view.steps.find((step) => step.state === "failed")?.phase).toBe("start");
      expect(view.logs.find((entry) => entry.phase === "start")?.text).toContain("Cannot start: APP_MODE is crash.");
      expect((await getPreviewSetup(db, acme, repo.id)).tested?.healthy).toBe(false);
      const [row] = await db.select().from(previews);
      expect(existsSync(path.join(local.root, "boxes", row!.sandboxId!))).toBe(false);
    }, 90_000);

    it("stops at the failing command of the repository", async () => {
      await configured({ setup: ["node setup.js", "node -e \"console.log('migrating'); process.exit(3)\""] });
      await startTestPreview(db, deps, acme, repo.id);
      const view = await settle();
      expect(view.status).toBe("failed");
      expect(view.steps.find((step) => step.state === "failed")?.phase).toBe("setup");
      expect(view.logs.find((entry) => entry.phase === "setup")?.text).toContain("migrating");
    }, 90_000);

    it("does not start without a configuration, a supported repository, or every test value", async () => {
      await expect(startTestPreview(db, deps, acme, repo.id)).rejects.toSatisfy(rejectsWith("invalid"));
      await savePreviewConfig(db, acme, repo.id, tinyConfig(port));
      await expect(startTestPreview(db, deps, acme, repo.id)).rejects.toSatisfy(rejectsWith("invalid"));
      await configured({ supported: false, unsupportedReason: "This is a mobile application." });
      await expect(startTestPreview(db, deps, acme, repo.id)).rejects.toSatisfy(rejectsWith("invalid"));
      expect(await db.select().from(previews)).toHaveLength(0);
    });

    it("a new configuration voids the result of the test", async () => {
      await configured();
      await startTestPreview(db, deps, acme, repo.id);
      await settle();
      expect((await getPreviewSetup(db, acme, repo.id)).tested?.healthy).toBe(true);
      const setup = await savePreviewConfig(db, acme, repo.id, tinyConfig(port, { healthPath: "/" }));
      expect(setup.tested).toBeNull();
    }, 90_000);
  });

  describe("limits", () => {
    /** A provider that makes nothing: these tests are about our own counting. */
    function idleProvider(): SandboxProvider & { created: number; killed: string[] } {
      const real = createLocalSandbox(local.root, sandboxEnv());
      const state = { created: 0, killed: [] as string[] };
      return Object.assign(state, {
        name: "local" as const,
        layout: real.layout,
        create: async () => {
          state.created += 1;
          return real.create({ previewId: "", orgId: "", timeoutMs: 0, retentionMs: 0 });
        },
        writeFile: async () => undefined,
        exec: async () => ({ exitCode: 0, stdout: "" }),
        spawn: async () => undefined,
        url: real.url,
        cloneSource: real.cloneSource,
        keepAlive: async () => "running" as const,
        kill: async (sandboxId: string) => {
          state.killed.push(sandboxId);
          await real.kill(sandboxId);
        },
      });
    }

    it("a new test replaces the previous one, and a workspace has a ceiling of live sandboxes", async () => {
      const idle = idleProvider();
      const idleDeps = { github, sandbox: idle };
      await configured();
      await startTestPreview(db, idleDeps, acme, repo.id);
      await startTestPreview(db, idleDeps, acme, repo.id);
      expect(idle.killed).toHaveLength(1);
      const rows = await db.select().from(previews);
      expect(rows.map((row) => row.status).sort()).toEqual(["starting", "stopped"]);

      // Live previews of other kinds (the requests of a later step) count towards the ceiling.
      const [live] = rows.filter((row) => row.status === "starting");
      for (let extra = 1; extra < MAX_ACTIVE_SANDBOXES; extra += 1) {
        await db.insert(previews).values({ ...live!, id: crypto.randomUUID(), kind: "request", sandboxId: null });
      }
      await db.update(previews).set({ kind: "request" }).where(eq(previews.id, live!.id));
      await expect(startTestPreview(db, idleDeps, acme, repo.id)).rejects.toSatisfy(rejectsWith("sandboxLimit"));
      expect(idle.created).toBe(2);
    });

    it("limits how often a workspace starts sandboxes", async () => {
      const idleDeps = { github, sandbox: idleProvider() };
      await configured();
      for (let i = 0; i < RATE_RULES.sandboxStart.limit; i += 1) await startTestPreview(db, idleDeps, acme, repo.id);
      await expect(startTestPreview(db, idleDeps, acme, repo.id)).rejects.toSatisfy(rejectsWith("rateLimited"));
    });

    it("gives up on a preview that is still starting after the time limit", async () => {
      const idle = idleProvider();
      await configured();
      const started = await startTestPreview(db, { github, sandbox: idle }, acme, repo.id);
      const later = new Date(Date.now() + 26 * 60_000);
      const view = await getTestPreview(db, { github, sandbox: idle }, acme, repo.id, later);
      expect(view).toMatchObject({ id: started.id, status: "failed", failure: "timedOut" });
      expect(idle.killed).toHaveLength(1);
    });
  });

  describe("who may do what", () => {
    it("another workspace can neither see nor touch a repository's preview", async () => {
      await configured();
      const view = await startTestPreview(db, deps, acme, repo.id);
      await settle();
      const refusals = [
        getPreviewSetup(db, globex, repo.id),
        savePreviewConfig(db, globex, repo.id, tinyConfig(port)),
        setPreviewValue(db, globex, repo.id, { name: "API_TOKEN", value: "x" }),
        removePreviewValue(db, globex, repo.id, "API_TOKEN"),
        startTestPreview(db, deps, globex, repo.id),
        getTestPreview(db, deps, globex, repo.id),
        enterPreview(db, deps, globex, view.id),
        stopPreview(db, deps, globex, view.id),
      ];
      for (const refusal of refusals) await expect(refusal).rejects.toSatisfy(rejectsWith("notFound"));
      expect((await getTestPreview(db, deps, acme, repo.id))?.status).toBe("ready");
      expect((await getPreviewSetup(db, acme, repo.id)).valuesSet).toEqual(["API_TOKEN"]);
    }, 90_000);

    it("only an Admin configures; a Validator may open the test preview; a Requester may not", async () => {
      await configured();
      const view = await startTestPreview(db, deps, acme, repo.id);
      await settle();
      const validator = await addMember("validator");
      const requester = await addMember("requester");
      for (const scope of [validator, requester]) {
        await expect(getPreviewSetup(db, scope, repo.id)).rejects.toSatisfy(rejectsWith("forbidden"));
        await expect(savePreviewConfig(db, scope, repo.id, tinyConfig(port))).rejects.toSatisfy(rejectsWith("forbidden"));
        await expect(setPreviewValue(db, scope, repo.id, { name: "API_TOKEN", value: "x" })).rejects.toSatisfy(rejectsWith("forbidden"));
        await expect(startTestPreview(db, deps, scope, repo.id)).rejects.toSatisfy(rejectsWith("forbidden"));
        await expect(stopPreview(db, deps, scope, view.id)).rejects.toSatisfy(rejectsWith("forbidden"));
      }
      expect((await enterPreview(db, deps, validator, view.id)).state).toBe("open");
      await expect(enterPreview(db, deps, requester, view.id)).rejects.toSatisfy(rejectsWith("forbidden"));
    }, 90_000);
  });
});
