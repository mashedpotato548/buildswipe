"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/orders", label: "Orders" },
  { href: "/customers", label: "Customers" },
];

// A Client Component only because the current page is read in the browser,
// to mark the active link.
export function MainNav() {
  const pathname = usePathname();

  return (
    <nav className="main-nav" aria-label="Main">
      {LINKS.map(({ href, label }) => {
        const isCurrent = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link key={href} href={href} aria-current={isCurrent ? "page" : undefined}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
