import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditEvents, invitations, memberships } from "@/server/db/schema";
import type { Db } from "@/server/db/types";
import { AppError } from "@/server/errors";
import {
  acceptInvitation,
  inviteMember,
  listInvitations,
  listInvitationsFor,
  revokeInvitation,
} from "@/server/services/invitations";
import { changeMemberRole, listMembers, removeMember } from "@/server/services/members";
import { listOrgsFor } from "@/server/services/orgs";
import { requireScope, resolveScope } from "@/server/tenant";
import { addUser, createTestDb, twoCompanies } from "../../support/test-db";

/**
 * PROMPT_MVP §7: a user of company A can neither read nor act on what
 * belongs to company B. Each test tries, as Alice (Admin of Acme), to reach
 * Globex, where she is nobody.
 */
describe("isolation between companies", () => {
  let db: Db;
  let close: () => Promise<void>;
  let world: Awaited<ReturnType<typeof twoCompanies>>;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    world = await twoCompanies(db);
  });
  afterAll(() => close());

  const code = (error: unknown) => (error instanceof AppError ? error.code : error);

  it("gives no scope on a workspace the viewer is not a member of", async () => {
    expect(await resolveScope(db, world.alice, world.globex.slug)).toBeNull();
    await expect(requireScope(db, world.alice, world.globex.slug)).rejects.toSatisfy(
      (error) => code(error) === "notFound",
    );
    // Same answer as a workspace that does not exist: its existence is not revealed.
    await expect(requireScope(db, world.alice, "no-such-workspace")).rejects.toSatisfy(
      (error) => code(error) === "notFound",
    );
  });

  it("lists only the viewer's own workspaces and members", async () => {
    expect((await listOrgsFor(db, world.alice)).map((org) => org.slug)).toEqual(["acme"]);
    const acme = await requireScope(db, world.alice, "acme");
    const members = await listMembers(db, acme);
    expect(members.map((member) => member.email)).toEqual(["alice@example.com"]);
  });

  it("cannot change or remove a member of another company, even with the right id", async () => {
    const acme = await requireScope(db, world.alice, "acme");
    const [bobMembership] = await db
      .select()
      .from(memberships)
      .where(eq(memberships.orgId, world.globex.id));
    expect(bobMembership).toBeDefined();

    await expect(changeMemberRole(db, acme, bobMembership!.id, "requester")).rejects.toSatisfy(
      (error) => code(error) === "notFound",
    );
    await expect(removeMember(db, acme, bobMembership!.id)).rejects.toSatisfy(
      (error) => code(error) === "notFound",
    );

    const [after] = await db.select().from(memberships).where(eq(memberships.id, bobMembership!.id));
    expect(after?.role).toBe("admin");
  });

  it("cannot see or revoke another company's invitations", async () => {
    const acme = await requireScope(db, world.alice, "acme");
    const globex = await requireScope(db, world.bob, "globex");
    const theirs = await inviteMember(db, globex, { email: "carol@example.com", role: "validator" });

    expect(await listInvitations(db, acme)).toEqual([]);
    await expect(revokeInvitation(db, acme, theirs.id)).rejects.toSatisfy(
      (error) => code(error) === "notFound",
    );
    expect((await listInvitations(db, globex)).map((invitation) => invitation.email)).toEqual([
      "carol@example.com",
    ]);
  });

  it("cannot accept an invitation addressed to someone else", async () => {
    const globex = await requireScope(db, world.bob, "globex");
    const forDave = await inviteMember(db, globex, { email: "dave@example.com", role: "requester" });

    expect(await listInvitationsFor(db, world.alice)).toEqual([]);
    await expect(acceptInvitation(db, world.alice, forDave.id)).rejects.toSatisfy(
      (error) => code(error) === "notFound",
    );
    expect(await resolveScope(db, world.alice, "globex")).toBeNull();

    const dave = await addUser(db, "dave");
    expect((await listInvitationsFor(db, dave)).map((invitation) => invitation.orgName)).toEqual(["Globex"]);
    expect(await acceptInvitation(db, dave, forDave.id)).toBe("globex");
    expect((await requireScope(db, dave, "globex")).role).toBe("requester");
    // Joining Globex gives nothing in Acme.
    expect(await resolveScope(db, dave, "acme")).toBeNull();
  });

  it("keeps each company's audit log apart", async () => {
    const acmeEvents = await db.select().from(auditEvents).where(eq(auditEvents.orgId, world.acme.id));
    const globexEvents = await db.select().from(auditEvents).where(eq(auditEvents.orgId, world.globex.id));
    expect(acmeEvents.map((event) => event.action)).toEqual(["workspace.created"]);
    expect(globexEvents.map((event) => event.action)).toEqual([
      "workspace.created",
      "member.invited",
      "member.invited",
      "member.joined",
    ]);
  });

  it("removing a member ends their access at once", async () => {
    const globexAsBob = await requireScope(db, world.bob, "globex");
    const dave = await addUser(db, "dave");
    const daveScope = await requireScope(db, dave, "globex");
    const members = await listMembers(db, globexAsBob);
    const daveRow = members.find((member) => member.userId === dave.id);
    await removeMember(db, globexAsBob, daveRow!.membershipId);

    expect(await resolveScope(db, dave, "globex")).toBeNull();
    // A scope obtained before the removal is per request; a new request gets none.
    expect(daveScope.role).toBe("requester");
    const stale = await db.select().from(invitations).where(eq(invitations.email, "dave@example.com"));
    expect(stale.every((invitation) => invitation.acceptedAt !== null)).toBe(true);
  });
});
