import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Status } from "@/components/ui/status";
import { VapidGenerator } from "@/features/notifications/vapid-generator";
import { PageFrame, Rows } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { setupStatus } from "@/server/env";

export const metadata: Metadata = { title: m.setup.title };

/**
 * Helps the person deploying the app see what is still missing. It shows
 * three yes/no facts and no value, and disappears once everything is set.
 */
export default function SetupPage() {
  const status = setupStatus();
  if (status.auth && status.database && status.push) notFound();
  const items = ["auth", "database", "push"] as const;
  return (
    <PageFrame title={m.setup.title}>
      <p className="text-muted">{m.setup.body}</p>
      <Rows data-testid="setup-status">
        {items.map((item) => (
          <li key={item} className="flex items-center gap-1.5 p-1.5" data-testid={`setup-${item}`} data-ready={status[item]}>
            <p className="min-w-0 flex-1">{m.setup.items[item]}</p>
            <Status tone={status[item] ? "positive" : "caution"}>{status[item] ? m.setup.done : m.setup.missing}</Status>
          </li>
        ))}
      </Rows>
      {status.push ? null : <VapidGenerator />}
    </PageFrame>
  );
}
