import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import * as webpush from "web-push";

const PORT = 3210;
const DB_PORT = 54329;

/**
 * Signs the test sessions (tests/e2e/support/session.ts). Random per run
 * unless given, and only honoured by an app that is not hosted.
 */
process.env.E2E_AUTH_SECRET ??= randomBytes(32).toString("hex");

const vapid = webpush.generateVAPIDKeys();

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
};

/**
 * End-to-end tests run against the production build, on a phone-sized
 * touch screen and on a desktop, with a throwaway in-memory database.
 */
export default defineConfig({
  testDir: "tests/e2e",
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
      command: `npm run build && npm run start -- -p ${PORT}`,
      url: `http://localhost:${PORT}/sample`,
      env: appEnv,
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
});
