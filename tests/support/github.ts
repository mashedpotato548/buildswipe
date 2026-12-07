import { generateKeyPairSync } from "node:crypto";
import type { GitHubAppConfig } from "@/server/env";
import { createGitHub, type GitHub } from "@/server/github/client";
import { FakeGitHub } from "./fake-github.mjs";

const keys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});

export const TEST_GITHUB_APP: GitHubAppConfig = {
  appId: "424242",
  slug: "buildswipe-test",
  privateKey: keys.privateKey,
  webhookSecret: "test-webhook-secret-test-webhook-secret",
  clientId: "Iv23liTESTCLIENT",
  clientSecret: "test-client-secret",
  apiUrl: "https://api.github.test",
  webUrl: "https://github.test",
};

/** Our real GitHub client, talking to the stand-in GitHub in memory. */
export function fakeGitHub(): { fake: FakeGitHub; github: GitHub } {
  const fake = new FakeGitHub({
    clientId: TEST_GITHUB_APP.clientId,
    clientSecret: TEST_GITHUB_APP.clientSecret,
    slug: TEST_GITHUB_APP.slug,
    publicKey: keys.publicKey,
  });
  const github = createGitHub(TEST_GITHUB_APP, (input, init) => fake.handle(new Request(input as string, init)));
  return { fake, github };
}

/** What GitHub's site does when a signed-in person authorizes our App: hands back a one-time code. */
export async function authorizeAs(fake: FakeGitHub, login: string, authorizeUrl: string) {
  const response = await fake.handle(new Request(authorizeUrl, { headers: { cookie: `gh_user=${login}` } }));
  const back = new URL(response.headers.get("location")!);
  return { code: back.searchParams.get("code"), state: back.searchParams.get("state"), error: back.searchParams.get("error") };
}
