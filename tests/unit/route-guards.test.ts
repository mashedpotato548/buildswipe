import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * PROMPT_MVP §7: "a test that fails if a field or a route accepts a value
 * that looks like a subscription token". This is the first half: no route
 * can exist without the guard. tests/e2e/security.spec.ts then sends a token
 * to each of them and expects a refusal.
 */
function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(full);
    return entry.name === "route.ts" ? [full] : [];
  });
}

/**
 * The one door that is not a browser route. GitHub's webhooks carry no
 * session and cannot be refused for their content (GitHub would redeliver
 * for ever): the signature is checked before a byte is parsed, and nothing
 * free-form from a payload is stored (tests/unit/server/github.test.ts).
 */
const SIGNED_BY_SENDER = new Set(["src/app/api/webhooks/github/route.ts"]);

describe("every API route goes through the guards", () => {
  const files = routeFiles("src/app/api");

  it("finds the routes", () => {
    expect(files.length).toBeGreaterThanOrEqual(25);
  });

  it.each(files)("%s", (file) => {
    const source = readFileSync(file, "utf8");
    if (SIGNED_BY_SENDER.has(file)) {
      const signature = source.indexOf("isValidSignature(");
      expect(signature).toBeGreaterThan(-1);
      expect(signature, "the signature is checked before the body is parsed").toBeLessThan(source.indexOf("JSON.parse("));
      return;
    }
    // route(): a signed-in browser. runRoute(): one of our workflow runs, with its run token.
    const usesWrapper = /from "@\/server\/(http|run-http)"/.test(source) && /=\s*(route|runRoute)[<(]/.test(source);
    // readJsonBody() is the guard the wrapper itself uses (src/server/http-core.ts).
    const guardsItself = source.includes("containsClaudeCredential(") || source.includes("readJsonBody(");
    expect(usesWrapper || guardsItself).toBe(true);
    // Each exported handler is built by the wrapper (or is the one sample route that guards itself).
    const handlers = [...source.matchAll(/export (?:const|async function) (GET|POST|PUT|PATCH|DELETE)\b([^\n]*)/g)];
    expect(handlers.length).toBeGreaterThan(0);
    for (const [, method, rest] of handlers) {
      expect(guardsItself || /=\s*(route|runRoute)[<(]/.test(rest ?? ""), `${file} ${method}`).toBe(true);
    }
  });

  it("the security test lists every route", () => {
    const spec = readFileSync("tests/e2e/security.spec.ts", "utf8");
    for (const file of files) {
      if (file.includes("api/demo/")) continue; // covered in tests/e2e/shell.spec.ts
      const pattern = file
        .replace(/^src\/app/, "")
        .replace(/\/route\.ts$/, "")
        .replace(/\[slug\]/g, "${slug}")
        // Every other segment is an id.
        .replace(/\[[A-Za-z]+\]/g, "${id}");
      expect(spec, pattern).toContain(pattern);
    }
  });
});
