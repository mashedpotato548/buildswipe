import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { buttonClass } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Status } from "@/components/ui/status";
import { Centered } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listOrgsFor } from "@/server/services/orgs";

/** Signed-in people go straight to their workspace; everyone else sees the front door. */
async function Door() {
  const session = await getSession();
  if (session.status === "ok") {
    const [first] = await listOrgsFor(getDb(), session.viewer);
    redirect(first ? `/w/${first.slug}` : "/welcome");
  }

  if (session.status === "notConfigured") {
    return (
      <div className="flex flex-col gap-1.5" data-testid="not-configured">
        <Status tone="caution">{m.home.notConfigured.title}</Status>
        <p className="text-muted">{m.home.notConfigured.body}</p>
        <Link href="/sample" className={buttonClass("primary")}>
          {m.home.sample}
        </Link>
        <Link href="/setup" className={buttonClass("secondary")}>
          {m.home.notConfigured.setup}
        </Link>
      </div>
    );
  }

  if (session.status === "unverified") {
    return (
      <div className="flex flex-col gap-1" data-testid="unverified">
        <Status tone="caution">{m.home.unverified.title}</Status>
        <p className="text-muted">{m.home.unverified.body}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1" data-testid="signed-out">
      <Link href="/sign-in" className={buttonClass("primary")}>
        {m.home.signIn}
      </Link>
      <Link href="/sign-up" className={buttonClass("secondary")}>
        {m.home.signUp}
      </Link>
      <Link href="/sample" className={buttonClass("quiet")}>
        {m.home.sample}
      </Link>
    </div>
  );
}

export default function Home() {
  return (
    <Centered>
      <div className="flex flex-col gap-1">
        <h1 className="text-display font-semibold">{m.app.name}</h1>
        <p className="text-muted">{m.home.tagline}</p>
      </div>
      <Suspense fallback={<Skeleton className="h-12" />}>
        <Door />
      </Suspense>
    </Centered>
  );
}
