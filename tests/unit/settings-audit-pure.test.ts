import { describe, expect, it } from "vitest";
import { can } from "@/features/access/roles";
import { auditAction, auditActor, auditCsv, auditNotes, auditRequest, csvCell, type AuditEntry } from "@/features/audit/format";
import { getDemoCards, getSampleCards, isDemoCardId } from "@/features/demo/sample-cards";
import { DEFAULT_PROTECTED, MAX_PATTERNS } from "@/features/requests/protected";
import { DEFAULT_MAX_DIFF_LINES, detectSensitive, diffLimitOf, MAX_DETECTED, mayDecideOn, mergeMethodOf, readPatterns } from "@/features/repos/settings";
import { m } from "@/i18n";
import type { AuditAction } from "@/server/services/audit";

describe("repository rules (pure)", () => {
  it("reads patterns one per line: trimmed, no blanks, no repeats", () => {
    expect(readPatterns([" .github/** ", "", "  ", ".env", ".env", "**/auth/**"])).toEqual({ ok: true, patterns: [".github/**", ".env", "**/auth/**"] });
    expect(readPatterns([])).toEqual({ ok: true, patterns: [] });
  });

  it("refuses the whole list at the first pattern it cannot read", () => {
    for (const bad of ["/absolute", "../up/**", "a***", "new\u0000line", "x".repeat(201), "semi;colon"]) {
      const result = readPatterns([".env", bad]);
      expect(result.ok, bad).toBe(false);
    }
    expect(readPatterns(Array.from({ length: MAX_PATTERNS + 1 }, (_, index) => `f${index}/**`)).ok).toBe(false);
    expect(readPatterns(Array.from({ length: MAX_PATTERNS }, (_, index) => `f${index}/**`)).ok).toBe(true);
  });

  it("keeps a setting inside its limits, whatever was stored", () => {
    expect(diffLimitOf(null)).toBe(DEFAULT_MAX_DIFF_LINES);
    expect(diffLimitOf(undefined)).toBe(DEFAULT_MAX_DIFF_LINES);
    expect(diffLimitOf(400)).toBe(400);
    for (const odd of [0, -5, 12.5, 49, 1_000_000, Number.NaN]) expect(diffLimitOf(odd)).toBe(DEFAULT_MAX_DIFF_LINES);
    expect(mergeMethodOf("merge")).toBe("merge");
    expect(mergeMethodOf("rebase")).toBe("rebase");
    for (const odd of ["squash", "force", "", null, 3]) expect(mergeMethodOf(odd)).toBe("squash");
  });

  it("a list of Validators narrows who decides; no list means everyone who reviews", () => {
    expect(mayDecideOn(null, "u1")).toBe(true);
    expect(mayDecideOn(undefined, "u1")).toBe(true);
    expect(mayDecideOn(["u1", "u2"], "u1")).toBe(true);
    expect(mayDecideOn(["u2"], "u1")).toBe(false);
    expect(mayDecideOn([], "u1")).toBe(false);
  });

  it("suggests the sensitive folders the patterns do not cover yet", () => {
    const folders = ["src", "src/auth", "src/authentication", "src/authentication/sso", "app/checkout", "lib/stripe", "db/migrate", "node_modules/stripe", "vendor/oauth", "docs/login", "src/Billing"];
    // Covered by the defaults: src/auth and src/Billing (case ignored). Never suggested: dependencies. Nested in a found folder: skipped.
    expect(detectSensitive(folders)).toEqual(["db/migrate/**", "docs/login/**", "lib/stripe/**", "app/checkout/**", "src/authentication/**"]);
    expect(detectSensitive(folders, [...DEFAULT_PROTECTED, "lib/**", "app/checkout/**"])).toEqual(["db/migrate/**", "docs/login/**", "src/authentication/**"]);
    expect(detectSensitive(["src", "docs"])).toEqual([]);
    // A folder name our patterns cannot express is left out rather than guessed.
    expect(detectSensitive(["we\"ird/login", "ok/login"])).toEqual(["ok/login/**"]);
    expect(detectSensitive(Array.from({ length: 40 }, (_, index) => `pkg${index}/login`))).toHaveLength(MAX_DETECTED);
  });
});

describe("audit log (pure)", () => {
  const entry = (over: Partial<AuditEntry>): AuditEntry => ({ id: "00000000-0000-4000-8000-000000000001", at: "2026-12-08T10:00:00.000Z", actor: "Vera", email: "vera@example.com", action: "request.merged", detail: null, ...over });

  it("every action the server records has its words", () => {
    // The union type is the list: a new action without wording fails to compile here.
    const worded: Record<AuditAction, string> = m.audit.actions;
    expect(Object.values(worded).every((label) => label.length > 0)).toBe(true);
    // An action from a newer version is shown as it is rather than hidden.
    expect(auditAction("something.new")).toBe("something.new");
    expect(auditAction("request.merged")).toBe("Merged");
  });

  it("says who: a person, BuildSwipe itself, or GitHub", () => {
    expect(auditActor(entry({}))).toBe("Vera");
    expect(auditActor(entry({ actor: null }))).toBe("vera@example.com");
    expect(auditActor(entry({ actor: null, email: null, action: "request.pullOpened" }))).toBe("BuildSwipe");
    expect(auditActor(entry({ actor: null, email: null, action: "request.mergedOnGithub" }))).toBe("GitHub");
  });

  it("puts a line's details into words, from known keys only", () => {
    expect(auditRequest({ request: 12 })).toBe("Request #12");
    expect(auditRequest({ repo: "a/b" })).toBeNull();
    expect(auditNotes({ request: 12, pull: 7, method: "squash" })).toEqual(["Pull request #7", "Method: squash"]);
    expect(auditNotes({ request: 3, reason: "tooRisky" })).toEqual(["Too risky"]);
    expect(auditNotes({ request: 3, round: 0 })).toEqual([]);
    expect(auditNotes({ request: 3, round: 1 })).toEqual(["Round 2"]);
    expect(auditNotes({ member: "id", memberName: "Rita", from: "requester", to: "validator" })).toEqual(["Rita", "Requester → Validator"]);
    expect(auditNotes({ email: "new@example.com", role: "validator" })).toEqual(["new@example.com", "Validator"]);
    expect(auditNotes({ request: 3, round: 0, passed: 2, failed: 1, blocked: 0 })).toEqual(["2 passed, 1 failed, 0 blocked"]);
    expect(auditNotes({ request: 3, ran: false })).toEqual(["QA did not run"]);
    expect(auditNotes({ repo: "acme/shop", changed: "mergeMethod, qaEnabled" })).toEqual(["acme/shop", "Changed: mergeMethod, qaEnabled"]);
    // Unknown keys and odd values say nothing.
    expect(auditNotes({ surprise: "x", reason: "made-up", role: "owner" })).toEqual([]);
    expect(auditNotes(null)).toEqual([]);
  });

  it("writes a CSV that a spreadsheet cannot be tricked by", () => {
    expect(csvCell("plain")).toBe("\"plain\"");
    expect(csvCell("say \"hi\", ok")).toBe("\"say \"\"hi\"\", ok\"");
    // A cell a spreadsheet would run as a formula is defused.
    for (const formula of ["=HYPERLINK(\"http://x\")", "+1+1", "-2", "@SUM(A1)", "\tcmd"]) expect(csvCell(formula).startsWith("\"'")).toBe(true);

    const file = auditCsv([
      entry({ detail: { request: 12, pull: 7, method: "squash" } }),
      entry({ actor: "=cmd|' /C calc'!A0", email: null, action: "member.invited", detail: { email: "+evil@example.com", role: "requester" } }),
    ]);
    const lines = file.replace("﻿", "").trimEnd().split("\r\n");
    expect(lines[0]).toBe("\"when_utc\",\"who\",\"email\",\"action\",\"request\",\"details\"");
    expect(lines[1]).toBe("\"2026-12-08T10:00:00.000Z\",\"Vera\",\"vera@example.com\",\"Merged\",\"#12\",\"Pull request #7; Method: squash\"");
    expect(lines[2]).toBe("\"2026-12-08T10:00:00.000Z\",\"'=cmd|' /C calc'!A0\",\"\",\"Invited a member\",\"\",\"'+evil@example.com; Requester\"");
    expect(file.startsWith("﻿")).toBe(true);
    expect(auditCsv([]).trimEnd().split("\r\n")).toHaveLength(1);
  });

  it("Admins and Validators read the log; a Requester does not", () => {
    expect(can("admin", "audit.view")).toBe(true);
    expect(can("validator", "audit.view")).toBe(true);
    expect(can("requester", "audit.view")).toBe(false);
  });
});

describe("demo cards", () => {
  it("are the sample cards, marked, with ids tied to the moment they were loaded", () => {
    const first = getDemoCards(1_000);
    const again = getDemoCards(2_000);
    expect(first).toHaveLength(getSampleCards(1_000).length);
    expect(first.every((card) => card.demo === true && isDemoCardId(card.id) && card.request === undefined)).toBe(true);
    // Loading again gives new ids: cards decided on a device come back.
    expect(first.map((card) => card.id).some((id) => again.map((card) => card.id).includes(id))).toBe(false);
    // Each one carries real recordings.
    expect(first.every((card) => card.qa.every((criterion) => criterion.videoUrl.startsWith("/demo/")))).toBe(true);
    // A real card's id is "<uuid>:<round>": never mistaken for a sample.
    expect(isDemoCardId("0b0e7a3e-58b1-4b3f-9c3e-6f1f0f0f0f0f:0")).toBe(false);
    expect(first.every((card) => card.id.length <= 64)).toBe(true);
  });
});
