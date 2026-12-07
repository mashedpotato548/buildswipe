import type { Metadata } from "next";
import { Suspense } from "react";
import { can } from "@/features/access/roles";
import { PageLoading } from "@/features/shell/page-frame";
import { TeamScreen } from "@/features/team/team-screen";
import { m } from "@/i18n";
import { appUrl } from "@/server/env";
import { requireWorkspace } from "@/server/page";
import { listInvitations } from "@/server/services/invitations";
import { listMembers } from "@/server/services/members";

export const metadata: Metadata = { title: m.team.title };

const shortDate = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });

async function Team({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { db, scope } = await requireWorkspace(slug, "team.view");
  const canManage = can(scope.role, "team.manage");
  const [members, invitations] = await Promise.all([
    listMembers(db, scope),
    canManage ? listInvitations(db, scope) : [],
  ]);
  return (
    <TeamScreen
      slug={scope.orgSlug}
      canManage={canManage}
      joinUrl={`${appUrl()}/sign-up`}
      members={members.map((member) => ({
        membershipId: member.membershipId,
        name: member.name,
        email: member.email,
        role: member.role,
        isViewer: member.userId === scope.userId,
      }))}
      invitations={invitations.map((invitation) => ({
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        expires: shortDate.format(invitation.expiresAt),
      }))}
    />
  );
}

export default function TeamPage({ params }: PageProps<"/w/[slug]/team">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Team params={params} />
    </Suspense>
  );
}
