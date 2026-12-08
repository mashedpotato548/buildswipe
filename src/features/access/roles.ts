/**
 * Roles and what each may do (PROMPT_MVP §3). Pure, shared by the server
 * (which decides) and the interface (which only hides what would be refused).
 */

export const ROLES = ["admin", "validator", "requester"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "team.view",
  "team.manage", // invite, change a role, remove a member
  "deck.view",
  "deck.decide", // merge, reject, request changes
  "request.create",
  "workspace.configure", // GitHub, preview, repository settings, demo data
  "audit.view", // the audit log and its export
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const GRANTS: Record<Role, readonly Permission[]> = {
  admin: PERMISSIONS,
  validator: ["team.view", "deck.view", "deck.decide", "audit.view"],
  requester: ["team.view", "request.create"],
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function can(role: Role, permission: Permission): boolean {
  return GRANTS[role].includes(permission);
}

/** Where a member lands when they open their workspace. */
export function homeSection(role: Role): "deck" | "requests" {
  return can(role, "deck.view") ? "deck" : "requests";
}

export type RoleChange =
  | { ok: true }
  | { ok: false; reason: "lastAdmin" | "sameRole" };

/**
 * A workspace always keeps at least one Admin: the last one can be neither
 * demoted nor removed, or nobody could invite or configure anything again.
 */
export function checkRoleChange(input: {
  currentRole: Role;
  nextRole: Role | null; // null = removal
  adminCount: number;
}): RoleChange {
  if (input.nextRole === input.currentRole) return { ok: false, reason: "sameRole" };
  const losesAdmin = input.currentRole === "admin" && input.nextRole !== "admin";
  if (losesAdmin && input.adminCount <= 1) return { ok: false, reason: "lastAdmin" };
  return { ok: true };
}
