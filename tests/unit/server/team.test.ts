import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/types";
import { AppError } from "@/server/errors";
import { acceptInvitation, inviteMember, listInvitations, listInvitationsFor } from "@/server/services/invitations";
import { changeMemberRole, listMembers, removeMember } from "@/server/services/members";
import { createOrg, listOrgsFor } from "@/server/services/orgs";
import { RATE_RULES } from "@/server/rate-limit";
import { requireScope } from "@/server/tenant";
import { addUser, createTestDb } from "../../support/test-db";

const code = (error: unknown) => (error instanceof AppError ? error.code : error);
const rejectsWith = (expected: string) => (error: unknown) => code(error) === expected;

describe("workspaces, roles and invitations", () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeEach(async () => {
    ({ db, close } = await createTestDb());
  });
  afterEach(() => close());

  async function acmeWith(...roles: Array<"admin" | "validator" | "requester">) {
    const owner = await addUser(db, "owner");
    const org = await createOrg(db, owner, "Acme CRM");
    const admin = await requireScope(db, owner, org.slug);
    const people = [];
    for (const [index, role] of roles.entries()) {
      const person = await addUser(db, `${role}${index}`);
      const invitation = await inviteMember(db, admin, { email: person.email, role });
      await acceptInvitation(db, person, invitation.id);
      people.push({ person, scope: await requireScope(db, person, org.slug) });
    }
    return { owner, org, admin, people };
  }

  it("makes the creator the first Admin and gives the workspace a readable address", async () => {
    const owner = await addUser(db, "owner");
    const first = await createOrg(db, owner, "  Acme   CRM ");
    const second = await createOrg(db, owner, "Acme CRM");
    expect(first).toMatchObject({ slug: "acme-crm", name: "Acme CRM", role: "admin" });
    expect(second.slug).toBe("acme-crm-2");
    expect((await listOrgsFor(db, owner)).map((org) => org.slug)).toEqual(["acme-crm", "acme-crm-2"]);
    await expect(createOrg(db, owner, " ")).rejects.toSatisfy(rejectsWith("invalid"));
  });

  it("limits how many workspaces one person creates in a day", async () => {
    const owner = await addUser(db, "owner");
    for (let i = 0; i < RATE_RULES.createWorkspace.limit; i += 1) await createOrg(db, owner, `Team ${i}`);
    await expect(createOrg(db, owner, "One too many")).rejects.toSatisfy(rejectsWith("rateLimited"));
  });

  it("lets only Admins invite, change roles and remove", async () => {
    const { admin, people } = await acmeWith("validator", "requester");
    const [validator, requester] = people;
    const members = await listMembers(db, admin);
    const requesterRow = members.find((member) => member.userId === requester!.person.id)!;

    for (const { scope } of people) {
      await expect(inviteMember(db, scope, { email: "x@example.com", role: "requester" })).rejects.toSatisfy(
        rejectsWith("forbidden"),
      );
      await expect(listInvitations(db, scope)).rejects.toSatisfy(rejectsWith("forbidden"));
      await expect(changeMemberRole(db, scope, requesterRow.membershipId, "admin")).rejects.toSatisfy(
        rejectsWith("forbidden"),
      );
      await expect(removeMember(db, scope, requesterRow.membershipId)).rejects.toSatisfy(rejectsWith("forbidden"));
      // Everyone can see who is in the team.
      expect(await listMembers(db, scope)).toHaveLength(3);
    }

    await changeMemberRole(db, admin, requesterRow.membershipId, "validator");
    expect((await requireScope(db, requester!.person, "acme-crm")).role).toBe("validator");
    expect(validator!.scope.role).toBe("validator");
  });

  it("never leaves a workspace without an Admin", async () => {
    const { owner, admin, people } = await acmeWith("validator");
    const members = await listMembers(db, admin);
    const ownerRow = members.find((member) => member.userId === owner.id)!;
    const validatorRow = members.find((member) => member.userId === people[0]!.person.id)!;

    await expect(changeMemberRole(db, admin, ownerRow.membershipId, "validator")).rejects.toSatisfy(
      rejectsWith("lastAdmin"),
    );
    await expect(removeMember(db, admin, ownerRow.membershipId)).rejects.toSatisfy(rejectsWith("lastAdmin"));

    // With a second Admin, the first may step down.
    await changeMemberRole(db, admin, validatorRow.membershipId, "admin");
    await changeMemberRole(db, admin, ownerRow.membershipId, "requester");
    expect((await requireScope(db, owner, "acme-crm")).role).toBe("requester");
  });

  it("normalises the address, refuses members and replaces an earlier invitation", async () => {
    const { owner, admin } = await acmeWith();
    await expect(inviteMember(db, admin, { email: "not-an-email", role: "requester" })).rejects.toSatisfy(
      rejectsWith("invalid"),
    );
    await expect(inviteMember(db, admin, { email: owner.email.toUpperCase(), role: "requester" })).rejects.toSatisfy(
      rejectsWith("alreadyMember"),
    );

    await inviteMember(db, admin, { email: "  Sara@Example.com ", role: "requester" });
    await inviteMember(db, admin, { email: "sara@example.com", role: "validator" });
    const pending = await listInvitations(db, admin);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ email: "sara@example.com", role: "validator" });

    const sara = await addUser(db, "sara");
    const received = await listInvitationsFor(db, sara);
    expect(received).toHaveLength(1);
    await acceptInvitation(db, sara, received[0]!.id);
    expect((await requireScope(db, sara, "acme-crm")).role).toBe("validator");
    // Used once.
    await expect(acceptInvitation(db, sara, received[0]!.id)).rejects.toSatisfy(rejectsWith("notFound"));
    expect(await listInvitations(db, admin)).toEqual([]);
  });

  it("lets an invitation expire", async () => {
    const { admin } = await acmeWith();
    const sentAt = new Date("2026-12-01T10:00:00Z");
    const invitation = await inviteMember(db, admin, { email: "late@example.com", role: "requester" }, sentAt);
    const late = await addUser(db, "late");
    const afterExpiry = new Date(invitation.expiresAt.getTime() + 1000);
    expect(await listInvitationsFor(db, late, afterExpiry)).toEqual([]);
    await expect(acceptInvitation(db, late, invitation.id, afterExpiry)).rejects.toSatisfy(rejectsWith("notFound"));
    expect(await listInvitations(db, admin, afterExpiry)).toEqual([]);
  });

  it("limits invitations per workspace per hour", async () => {
    const { admin } = await acmeWith();
    const now = new Date("2026-12-07T10:00:00Z");
    for (let i = 0; i < RATE_RULES.invite.limit; i += 1) {
      await inviteMember(db, admin, { email: `p${i}@example.com`, role: "requester" }, now);
    }
    await expect(inviteMember(db, admin, { email: "extra@example.com", role: "requester" }, now)).rejects.toSatisfy(
      rejectsWith("rateLimited"),
    );
    // The next hour is a new window.
    await inviteMember(db, admin, { email: "extra@example.com", role: "requester" }, new Date("2026-12-07T11:00:01Z"));
  });
});
