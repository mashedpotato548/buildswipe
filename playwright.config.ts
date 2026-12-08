import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import * as webpush from "web-push";

const PORT = 3210;
const BARE_PORT = 3211;
const DB_PORT = 54329;
const GITHUB_PORT = 54330;
const AI_PORT = 54331;
const STORAGE_PORT = 54332;

/**
 * Signs the test sessions (tests/e2e/support/session.ts). Random per run
 * unless given, and only honoured by an app that is not hosted.
 */
process.env.E2E_AUTH_SECRET ??= randomBytes(32).toString("hex");

const vapid = webpush.generateVAPIDKeys();

/**
 * A stand-in GitHub (tests/e2e/support/github-server.mjs) and a throwaway
 * GitHub App identity. The webhook secret is shared with the tests, which
 * sign the deliveries they send, exactly as GitHub would.
 */
process.env.GITHUB_WEBHOOK_SECRET ??= randomBytes(24).toString("hex");
process.env.E2E_GITHUB_URL = `http://127.0.0.1:${GITHUB_PORT}`;
process.env.E2E_BARE_URL = `http://localhost:${BARE_PORT}`;
const githubKeys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});
const githubIdentity = {
  GITHUB_APP_SLUG: "buildswipe-e2e",
  GITHUB_APP_CLIENT_ID: "Iv23liE2ECLIENT",
  GITHUB_APP_CLIENT_SECRET: randomBytes(16).toString("hex"),
};
const githubLocation = {
  GITHUB_API_URL: process.env.E2E_GITHUB_URL,
  GITHUB_WEB_URL: process.env.E2E_GITHUB_URL,
};

/**
 * Previews run in the local stand-in sandbox: real processes in this folder
 * (tests/e2e/support/preview.ts puts the repositories' code there).
 */
process.env.E2E_SANDBOX_DIR ??= mkdtempSync(path.join(os.tmpdir(), "bs-e2e-sandbox-"));

/**
 * QA recordings and request images go to a stand-in storage
 * (tests/support/fake-storage.mjs): files in this folder, behind the same
 * signed links as the real one.
 */
process.env.E2E_STORAGE_DIR ??= mkdtempSync(path.join(os.tmpdir(), "bs-e2e-storage-"));
const storageEnv = {
  LOCAL_STORAGE_DIR: process.env.E2E_STORAGE_DIR,
  LOCAL_STORAGE_SECRET: randomBytes(24).toString("hex"),
};

const appEnv = {
  DATABASE_URL: `postgres://postgres@127.0.0.1:${DB_PORT}/postgres`,
  // PGlite serves one connection at a time.
  DATABASE_POOL_MAX: "1",
  E2E_AUTH_SECRET: process.env.E2E_AUTH_SECRET,
  APP_URL: `http://localhost:${PORT}`,
  // A throwaway key pair so the "Enable notifications" flow can run; pushes go to a stub, never to a phone.
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  PUSH_TRANSPORT: "stub",
  APP_SECRET: randomBytes(32).toString("base64url"),
  GITHUB_APP_ID: "424242",
  GITHUB_APP_PRIVATE_KEY: githubKeys.privateKey,
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET,
  ...githubIdentity,
  ...githubLocation,
  // The request-sheet writer talks to a stand-in for Anthropic's API (tests/support/fake-anthropic.mjs).
  ANTHROPIC_API_KEY: "e2e-stand-in-key",
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${AI_PORT}`,
  SANDBOX_PROVIDER: "local",
  LOCAL_SANDBOX_DIR: process.env.E2E_SANDBOX_DIR,
  STORAGE_PROVIDER: "local",
  LOCAL_STORAGE_URL: `http://127.0.0.1:${STORAGE_PORT}`,
  ...storageEnv,
};

/**
 * End-to-end tests run against the production build, on a phone-sized
 * touch screen and on a desktop, with a throwaway in-memory database.
 */
export default defineConfig({
  testDir: "tests/e2e",
  globalTeardown: "./tests/e2e/support/teardown.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      command: "node tests/e2e/support/db-server.mjs",
      port: DB_PORT,
      env: { E2E_DB_PORT: String(DB_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "node tests/e2e/support/github-server.mjs",
      url: `${process.env.E2E_GITHUB_URL}/__health`,
      env: { E2E_GITHUB_PORT: String(GITHUB_PORT), E2E_GITHUB_PUBLIC_KEY: githubKeys.publicKey, ...githubIdentity },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "node tests/support/fake-anthropic.mjs",
      url: `http://127.0.0.1:${AI_PORT}/health`,
      env: { FAKE_ANTHROPIC_PORT: String(AI_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `node tests/support/fake-storage.mjs ${STORAGE_PORT}`,
      port: STORAGE_PORT,
      env: storageEnv,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npm run build && npm run start -- -p ${PORT}`,
      url: `http://localhost:${PORT}/sample`,
      env: appEnv,
      reuseExistingServer: false,
      timeout: 240_000,
    },
    {
      // The same build with nothing configured, as on the day of the first deployment:
      // the front door, the setup checklist and the creation of the GitHub App.
      command: `npm run start -- -p ${BARE_PORT}`,
      url: `http://localhost:${BARE_PORT}/sample`,
      // Nothing of this run's test identity may leak into it.
      env: { ...githubLocation, E2E_AUTH_SECRET: "", GITHUB_WEBHOOK_SECRET: "" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
