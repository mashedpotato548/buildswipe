import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { buttonClass } from "@/components/ui/button";
import { NotificationSettings } from "@/features/notifications/notification-settings";
import { PageFrame, PageLoading, Rows, Section } from "@/features/shell/page-frame";
import { SignOutButton } from "@/features/shell/sign-out";
import { m } from "@/i18n";
import { authMode, vapidKeys } from "@/server/env";
import { requireWorkspace } from "@/server/page";
import { listOrgsFor } from "@/server/services/orgs";
import { getNotificationPrefs } from "@/server/services/push";

export const metadata: Metadata = { title: m.settings.title };

async function Settings({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { db, viewer, scope } = await requireWorkspace(slug);
  const [prefs, orgs] = await Promise.all([getNotificationPrefs(db, viewer), listOrgsFor(db, viewer)]);
  return (
    <PageFrame title={m.settings.title}>
      <NotificationSettings
        vapidPublicKey={vapidKeys()?.publicKey ?? null}
        initial={{ push: prefs.push, quietStart: prefs.quietStart, quietEnd: prefs.quietEnd, timeZone: prefs.timeZone }}
      />

      <Section title={m.settings.account.workspaces}>
        <Rows data-testid="workspaces">
          {orgs.map((org) => (
            <li key={org.id} className="flex items-center gap-1.5 p-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{org.name}</p>
                <p className="text-small text-muted">{m.roles[org.role]}</p>
              </div>
              {org.id === scope.orgId ? (
                <p className="text-small text-muted">{m.settings.account.current}</p>
              ) : (
                <Link href={`/w/${org.slug}`} className={buttonClass("secondary", "sm")}>
                  {m.settings.account.open}
                </Link>
              )}
            </li>
          ))}
        </Rows>
        <Link href="/welcome" className="self-start text-small text-muted underline underline-offset-4">
          {m.settings.account.newWorkspace}
        </Link>
      </Section>

      <Section title={m.settings.account.title}>
        <p data-testid="signed-in-as">{m.auth.signedInAs(viewer.email)}</p>
        {authMode() === "clerk" ? (
          <div>
            <SignOutButton />
          </div>
        ) : null}
      </Section>
    </PageFrame>
  );
}

export default function SettingsPage({ params }: PageProps<"/w/[slug]/settings">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Settings params={params} />
    </Suspense>
  );
}
