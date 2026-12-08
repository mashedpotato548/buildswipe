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

/**
 * E-mail through Resend, as a complement to push (PROMPT_MVP §6.11). Optional:
 * without the key and a sender address, no e-mail is ever sent. The stand-in
 * address is for tests and is ignored on a hosted deployment.
 */
export function emailConfig(): { apiKey: string; from: string; baseUrl: string | null } | null {
  const apiKey = read("RESEND_API_KEY");
  const from = read("EMAIL_FROM");
  if (!apiKey || !from) return null;
  return { apiKey, from, baseUrl: isHosted() ? null : read("RESEND_BASE_URL") };
}

/** The public address of this deployment, without a trailing slash. */
export function appUrl(): string {
  const explicit = read("APP_URL");
  if (explicit) return explicit.replace(/\/+$/, "");
  const production = read("VERCEL_PROJECT_PRODUCTION_URL");
  if (production) return `https://${production}`;
  return "http://localhost:3000";
}

/** The root secret every signing and encryption key is derived from. */
export function appSecret(): string | null {
  const secret = read("APP_SECRET");
  return secret && secret.length >= 32 ? secret : null;
}

export type GitHubAppConfig = {
  appId: string;
  slug: string;
  privateKey: string;
  webhookSecret: string;
  clientId: string;
  clientSecret: string;
  /** REST API and website. Only ever different from GitHub's in local tests. */
  apiUrl: string;
  webUrl: string;
};

/** GitHub's addresses. A test may point the app at a stand-in GitHub; a hosted deployment never does. */
export function githubUrls(): { apiUrl: string; webUrl: string } {
  const local = !isHosted();
  return {
    apiUrl: (local && read("GITHUB_API_URL")) || "https://api.github.com",
    webUrl: (local && read("GITHUB_WEB_URL")) || "https://github.com",
  };
}

/** Our GitHub App. `null` until every one of its values is present. */
export function githubApp(): GitHubAppConfig | null {
  const appId = read("GITHUB_APP_ID");
  const slug = read("GITHUB_APP_SLUG");
  // Vercel stores a multi-line value as is; a single line with \n also works.
  const privateKey = read("GITHUB_APP_PRIVATE_KEY")?.replace(/\\n/g, "\n") ?? null;
  const webhookSecret = read("GITHUB_WEBHOOK_SECRET");
  const clientId = read("GITHUB_APP_CLIENT_ID");
  const clientSecret = read("GITHUB_APP_CLIENT_SECRET");
  if (!appId || !slug || !privateKey || !webhookSecret || !clientId || !clientSecret) return null;
  return { appId, slug, privateKey, webhookSecret, clientId, clientSecret, ...githubUrls() };
}

export type SandboxConfig =
  | { provider: "e2b"; apiKey: string; template: string; domain: string }
  | { provider: "local"; dir: string; env: Record<string, string> };

/**
 * Where previews run. E2B needs its key. The local stand-in runs real
 * processes on this machine: it exists for tests and is ignored on a hosted
 * deployment, like every other stand-in.
 */
export function sandboxConfig(): SandboxConfig | null {
  if (!isHosted() && read("SANDBOX_PROVIDER") === "local") {
    const dir = read("LOCAL_SANDBOX_DIR");
    if (!dir) return null;
    // The stand-in's processes start with PATH and the few variables named here (a proxy on a
    // developer's network, for instance), never with this application's own environment.
    const env: Record<string, string> = { PATH: read("PATH") ?? "/usr/local/bin:/usr/bin:/bin" };
    for (const name of (read("LOCAL_SANDBOX_PASS_ENV") ?? "").split(",")) {
      const value = read(name.trim());
      if (name.trim() && value) env[name.trim()] = value;
    }
    return { provider: "local", dir, env };
  }
  const apiKey = read("E2B_API_KEY");
  if (!apiKey) return null;
  return {
    provider: "e2b",
    apiKey,
    template: read("E2B_TEMPLATE") ?? "buildswipe-preview",
    domain: read("E2B_DOMAIN") ?? "e2b.app",
  };
}

export type AiConfig = { apiKey: string; model: string; baseUrl: string | null };

/**
 * The AI inside our application (request sheets, card summaries): Anthropic's
 * API with OUR key. This has nothing to do with the Claude subscription of a
 * Requester, which never reaches this application.
 */
export function aiConfig(): AiConfig | null {
  const apiKey = read("ANTHROPIC_API_KEY");
  if (!apiKey) return null;
  return {
    apiKey,
    // A fast, inexpensive model (PROMPT_MVP §5); change it without a deployment of code.
    model: read("ANTHROPIC_MODEL") ?? "claude-haiku-5-5",
    // Tests point this at a stand-in. Ignored on a hosted deployment.
    baseUrl: isHosted() ? null : read("ANTHROPIC_BASE_URL"),
  };
}

export type StorageConfig = { provider: "vercel-blob"; token: string } | { provider: "local"; dir: string; url: string; secret: string };

/**
 * Where QA recordings and attached images are kept: a private Vercel Blob
 * store (Vercel sets the token when the store is linked to the project). The
 * local stand-in exists for tests and is ignored on a hosted deployment.
 */
export function storageConfig(): StorageConfig | null {
  if (!isHosted() && read("STORAGE_PROVIDER") === "local") {
    const dir = read("LOCAL_STORAGE_DIR");
    const url = read("LOCAL_STORAGE_URL");
    const secret = read("LOCAL_STORAGE_SECRET");
    return dir && url && secret ? { provider: "local", dir, url: url.replace(/\/+$/, ""), secret } : null;
  }
  const token = read("BLOB_READ_WRITE_TOKEN");
  return token ? { provider: "vercel-blob", token } : null;
}

export type SetupStatus = {
  auth: boolean;
  database: boolean;
  push: boolean;
  secret: boolean;
  github: boolean;
  sandbox: boolean;
  ai: boolean;
  storage: boolean;
};

export function setupStatus(): SetupStatus {
  return {
    auth: authMode() !== "none",
    database: databaseUrl() !== null,
    push: vapidKeys() !== null,
    secret: appSecret() !== null,
    github: githubApp() !== null,
    sandbox: sandboxConfig() !== null,
    ai: aiConfig() !== null,
    storage: storageConfig() !== null,
  };
}

export function isConfigured(): boolean {
  const status = setupStatus();
  return status.auth && status.database;
}
