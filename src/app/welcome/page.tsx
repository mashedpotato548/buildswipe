import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { Centered } from "@/features/shell/page-frame";
import { WelcomeScreen } from "@/features/team/welcome-screen";
import { m } from "@/i18n";
import { getFreshSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listInvitationsFor } from "@/server/services/invitations";

export const metadata: Metadata = { title: m.welcome.title };

async function Welcome() {
  // Fresh: the e-mail decides which invitations are shown.
  const session = await getFreshSession();
  if (session.status === "signedOut") redirect("/sign-in");
  if (session.status !== "ok") redirect("/");
  const invitations = await listInvitationsFor(getDb(), session.viewer);
  return (
    <WelcomeScreen
      invitations={invitations.map((invitation) => ({
        id: invitation.id,
        orgName: invitation.orgName,
        role: invitation.role,
      }))}
    />
  );
}

export default function WelcomePage() {
  return (
    <Centered>
      <Suspense fallback={<Skeleton className="h-12" />}>
        <Welcome />
      </Suspense>
    </Centered>
  );
}
