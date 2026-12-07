import { isDatabaseUp } from "@/db/health";

// Always answered at request time: a cached "ok" would be meaningless.
export const dynamic = "force-dynamic";

// Public (see src/lib/access.ts). 200 {"ok":true} when the database answers, 503 otherwise.
export async function GET() {
  const ok = await isDatabaseUp();
  return Response.json({ ok }, { status: ok ? 200 : 503 });
}
