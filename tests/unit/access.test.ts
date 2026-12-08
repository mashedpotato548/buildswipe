import { describe, expect, it } from "vitest";
import { can, checkRoleChange, homeSection, isRole, PERMISSIONS, ROLES } from "@/features/access/roles";
import { cleanWorkspaceName, isEmail, normalizeEmail, slugify } from "@/features/access/validate";

describe("roles (PROMPT_MVP §3)", () => {
  it("gives the Admin everything", () => {
    for (const permission of PERMISSIONS) expect(can("admin", permission), permission).toBe(true);
  });

  it("lets the Validator review the deck and read the audit log, and nothing else", () => {
    expect(PERMISSIONS.filter((permission) => can("validator", permission))).toEqual([
      "team.view",
      "deck.view",
      "deck.decide",
      "audit.view",
    ]);
  });

  it("lets the Requester create requests, but never merge or manage", () => {
    expect(PERMISSIONS.filter((permission) => can("requester", permission))).toEqual([
      "team.view",
      "request.create",
    ]);
  });

  it("only one role can merge besides the Admin", () => {
    expect(ROLES.filter((role) => can(role, "deck.decide"))).toEqual(["admin", "validator"]);
  });

  it("opens each role on its own screen", () => {
    expect(homeSection("admin")).toBe("deck");
    expect(homeSection("validator")).toBe("deck");
    expect(homeSection("requester")).toBe("requests");
  });

  it("recognises roles", () => {
    expect(isRole("validator")).toBe(true);
    expect(isRole("owner")).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });

  it("keeps at least one Admin", () => {
    expect(checkRoleChange({ currentRole: "admin", nextRole: "validator", adminCount: 1 })).toEqual({
      ok: false,
      reason: "lastAdmin",
    });
    expect(checkRoleChange({ currentRole: "admin", nextRole: null, adminCount: 1 })).toEqual({
      ok: false,
      reason: "lastAdmin",
    });
    expect(checkRoleChange({ currentRole: "admin", nextRole: null, adminCount: 2 })).toEqual({ ok: true });
    expect(checkRoleChange({ currentRole: "requester", nextRole: null, adminCount: 1 })).toEqual({ ok: true });
    expect(checkRoleChange({ currentRole: "validator", nextRole: "validator", adminCount: 1 })).toEqual({
      ok: false,
      reason: "sameRole",
    });
  });
});

describe("input rules", () => {
  it("normalises and checks e-mail addresses", () => {
    expect(normalizeEmail("  Sara@Example.COM ")).toBe("sara@example.com");
    expect(isEmail("sara@example.com")).toBe(true);
    for (const bad of ["sara", "sara@", "@example.com", "sara@example", "sa ra@example.com", `${"a".repeat(250)}@x.io`]) {
      expect(isEmail(bad), bad).toBe(false);
    }
  });

  it("turns a company name into a readable address", () => {
    expect(slugify("Acme CRM, SARL")).toBe("acme-crm-sarl");
    expect(slugify("Société Générale")).toBe("societe-generale");
    expect(slugify("  --  ")).toBe("workspace");
    expect(slugify("شركة")).toBe("workspace");
    expect(slugify("new")).toBe("workspace");
    expect(slugify("x".repeat(80)).length).toBe(40);
    expect(cleanWorkspaceName("  Acme \n  CRM ")).toBe("Acme CRM");
  });
});
