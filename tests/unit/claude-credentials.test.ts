import { describe, expect, it } from "vitest";
import {
  containsClaudeCredential,
  looksLikeClaudeCredential,
} from "@/lib/security/claude-credentials";

const subscriptionToken = `sk-ant-oat01-${"Ab3_".repeat(12)}`;
const apiKey = `sk-ant-api03-${"Zx9-".repeat(12)}`;

describe("Claude credential guard", () => {
  it("recognises subscription tokens and API keys, even inside a sentence", () => {
    expect(looksLikeClaudeCredential(subscriptionToken)).toBe(true);
    expect(looksLikeClaudeCredential(apiKey)).toBe(true);
    expect(looksLikeClaudeCredential(`my token is ${subscriptionToken}, thanks`)).toBe(true);
  });

  it("does not flag ordinary text or secret names", () => {
    expect(looksLikeClaudeCredential("Add a button to export the list as CSV")).toBe(false);
    expect(looksLikeClaudeCredential("CLAUDE_TOKEN_SARA")).toBe(false);
    expect(looksLikeClaudeCredential("sk-ant-")).toBe(false);
  });

  it("finds a credential anywhere in a request body", () => {
    expect(containsClaudeCredential({ a: 1, b: { c: ["x", subscriptionToken] } })).toBe(true);
    expect(containsClaudeCredential({ [apiKey]: true })).toBe(true);
    expect(containsClaudeCredential({ secretName: "CLAUDE_TOKEN_SARA", n: null })).toBe(false);
  });
});
