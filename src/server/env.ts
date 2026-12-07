import "server-only";

/**
 * What this deployment is configured with. Values are read here and nowhere
 * else, so a missing key degrades one feature instead of crashing a page, and
 * no secret is ever echoed in an error.
 */

function read(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/** True on Vercel (production and previews). The test sign-in must never work there. */
export function isHosted(): boolean {
  return read("VERCEL") !== null;
}

export function databaseUrl(): string | null {
  return read("DATABASE_URL");
}

export type AuthMode = "clerk" | "test" | "none";

export function clerkKeys(): { publishableKey: string; secretKey: string } | null {
  const publishableKey = read("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY");
  const secretKey = read("CLERK_SECRET_KEY");
  return publishableKey && secretKey ? { publishableKey, secretKey } : null;
}

/** The secret that signs test sessions. Ignored on a hosted deployment. */
export function testAuthSecret(): string | null {
  if (isHosted()) return null;
  const secret = read("E2E_AUTH_SECRET");
  return secret && secret.length >= 32 ? secret : null;
}

export function authMode(): AuthMode {
  if (clerkKeys()) return "clerk";
  if (testAuthSecret()) return "test";
  return "none";
}

export function vapidKeys(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = read("NEXT_PUBLIC_VAPID_PUBLIC_KEY");
  const privateKey = read("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: read("VAPID_SUBJECT") ?? appUrl() };
}

/** The public address of this deployment, without a trailing slash. */
export function appUrl(): string {
  const explicit = read("APP_URL");
  if (explicit) return explicit.replace(/\/+$/, "");
  const production = read("VERCEL_PROJECT_PRODUCTION_URL");
  if (production) return `https://${production}`;
  return "http://localhost:3000";
}

export type SetupStatus = { auth: boolean; database: boolean; push: boolean };

export function setupStatus(): SetupStatus {
  return {
    auth: authMode() !== "none",
    database: databaseUrl() !== null,
    push: vapidKeys() !== null,
  };
}

export function isConfigured(): boolean {
  const status = setupStatus();
  return status.auth && status.database;
}
