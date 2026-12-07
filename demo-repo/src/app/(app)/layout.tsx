import { SiteHeader } from "@/components/site-header";
import { requireSession } from "@/lib/auth";

// Shared frame of the signed-in pages. The "(app)" folder is a route group:
// it does not appear in URLs.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();

  return (
    <>
      <SiteHeader email={session.email} />
      <main className="page">{children}</main>
    </>
  );
}
