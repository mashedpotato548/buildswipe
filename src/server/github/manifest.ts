import "server-only";
import { githubUrls } from "../env";
import { GitHubError } from "./client";

/**
 * Last step of the App Manifest flow: trades the one-time code GitHub gave
 * the deployer's browser for the new App's identifiers and secrets. Nothing
 * is stored or logged here; the values go straight back to that browser.
 */
export async function convertManifestCode(code: string, fetchImpl: typeof fetch = fetch) {
  const response = await fetchImpl(`${githubUrls().apiUrl}/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: "POST",
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2026-03-10", "user-agent": "buildswipe" },
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });
  if (!response.ok) throw new GitHubError(response.status, "manifest conversion");
  const json = (await response.json()) as Record<string, unknown>;
  const text = (key: string) => (typeof json[key] === "string" ? (json[key] as string) : null);
  const id = typeof json.id === "number" ? json.id : null;
  const slug = text("slug");
  const clientId = text("client_id");
  const clientSecret = text("client_secret");
  const webhookSecret = text("webhook_secret");
  const pem = text("pem");
  if (id === null || !slug || !clientId || !clientSecret || !webhookSecret || !pem) {
    throw new GitHubError(502, "manifest conversion (incomplete answer)");
  }
  return { id, slug, clientId, clientSecret, webhookSecret, pem };
}
