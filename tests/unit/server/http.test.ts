import { describe, expect, it } from "vitest";
import { readTestSession, signTestSession } from "@/server/auth/test-session";
import { AppError } from "@/server/errors";
import { isSameOrigin, MAX_BODY_BYTES, readJsonBody, toResponse } from "@/server/http-core";

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("https://buildswipe.example/api/orgs", { method: "POST", body, headers });
const code = (error: unknown) => (error instanceof AppError ? error.code : error);

describe("request guards", () => {
  it("refuses a Claude credential anywhere in the body, before anything else", async () => {
    const token = `sk-ant-oat01-${"Ab3_".repeat(12)}`;
    await expect(readJsonBody(post(JSON.stringify({ name: token })))).rejects.toSatisfy(
      (error) => code(error) === "credentialRejected",
    );
    await expect(readJsonBody(post(JSON.stringify({ a: { b: [{ c: `x ${token} y` }] } })))).rejects.toSatisfy(
      (error) => code(error) === "credentialRejected",
    );
    await expect(readJsonBody(post(JSON.stringify({ [token]: 1 })))).rejects.toSatisfy(
      (error) => code(error) === "credentialRejected",
    );
    // The name of a GitHub secret is not a credential (PROMPT_MVP §5.1).
    expect(await readJsonBody(post(JSON.stringify({ secretName: "CLAUDE_TOKEN_SARA" })))).toEqual({
      secretName: "CLAUDE_TOKEN_SARA",
    });
  });

  it("accepts only a small JSON object", async () => {
    expect(await readJsonBody(post(""))).toEqual({});
    for (const body of ["[1,2]", '"text"', "null", "{broken", JSON.stringify({ big: "x".repeat(MAX_BODY_BYTES) })]) {
      await expect(readJsonBody(post(body))).rejects.toSatisfy((error) => code(error) === "invalid");
    }
  });

  it("refuses a request that another site made the browser send", () => {
    const host = { host: "buildswipe.example" };
    expect(isSameOrigin(post("{}", { ...host, origin: "https://buildswipe.example" }))).toBe(true);
    expect(isSameOrigin(post("{}", { ...host, origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(post("{}", { ...host, origin: "null" }))).toBe(false);
    expect(isSameOrigin(post("{}", { ...host, "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isSameOrigin(post("{}", { ...host, "sec-fetch-site": "same-origin" }))).toBe(true);
    // Behind Vercel's proxy the public host is forwarded.
    expect(
      isSameOrigin(post("{}", { host: "internal", "x-forwarded-host": "buildswipe.example", origin: "https://buildswipe.example" })),
    ).toBe(true);
    // No browser headers at all: not a browser, so no visitor's session to abuse.
    expect(isSameOrigin(post("{}", host))).toBe(true);
  });

  it("never sends the detail of an unexpected error to the browser", async () => {
    const response = toResponse(new Error("connection to postgres://user:hunter2@db failed"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "server" });
    expect(toResponse(new AppError("lastAdmin")).status).toBe(409);
    expect(toResponse(new AppError("rateLimited")).status).toBe(429);
  });
});

describe("test sessions", () => {
  const secret = "s".repeat(32);
  const identity = { authId: "e2e_sara", email: "sara@example.com", name: "Sara" };

  it("round-trips an identity", () => {
    expect(readTestSession(signTestSession(identity, secret), secret)).toEqual(identity);
  });

  it("rejects a wrong secret, a changed payload and junk", () => {
    const cookie = signTestSession(identity, secret);
    expect(readTestSession(cookie, "t".repeat(32))).toBeNull();
    const [, signature] = cookie.split(".");
    const forged = Buffer.from(JSON.stringify({ ...identity, email: "admin@example.com" })).toString("base64url");
    expect(readTestSession(`${forged}.${signature}`, secret)).toBeNull();
    for (const junk of [undefined, "", "a", "a.b.c", ".", "a."]) expect(readTestSession(junk, secret)).toBeNull();
  });
});
