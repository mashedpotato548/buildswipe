import { auditCsv } from "@/features/audit/format";
import { route } from "@/server/http";
import { exportAudit } from "@/server/services/audit";
import { requireScope } from "@/server/tenant";

type Params = { slug: string };

/** The audit log as a CSV file (PROMPT_MVP §6.12). Same permission as the page; never cached. */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  const file = auditCsv(await exportAudit(db, scope));
  return new Response(file, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      // The slug is ours (letters, digits, dashes): safe in a file name.
      "content-disposition": `attachment; filename="buildswipe-audit-${scope.orgSlug}.csv"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
