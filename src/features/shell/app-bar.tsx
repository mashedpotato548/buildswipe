"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Inbox, Layers, Settings, Users, type LucideIcon } from "lucide-react";
import { can, type Role } from "@/features/access/roles";
import { m } from "@/i18n";
import { cn } from "@/lib/cn";
import { usePendingCount } from "./pending-count";

type Item = { key: "deck" | "requests" | "team" | "settings"; icon: LucideIcon };

function itemsFor(role: Role): Item[] {
  const items: Item[] = [];
  if (can(role, "deck.view")) items.push({ key: "deck", icon: Layers });
  if (can(role, "request.create")) items.push({ key: "requests", icon: Inbox });
  items.push({ key: "team", icon: Users }, { key: "settings", icon: Settings });
  return items;
}

/** The one bar of the app: where you are, and the few places you can go. */
export function AppBar({ slug, orgName, role }: { slug: string; orgName: string; role: Role }) {
  const pathname = usePathname();
  const pending = usePendingCount();
  return (
    <header className="mx-auto flex h-6 w-full max-w-page shrink-0 items-center gap-1 px-2">
      <p className="min-w-0 flex-1 truncate font-semibold" data-testid="workspace-name">
        {orgName}
      </p>
      <nav aria-label={m.nav.main} className="flex shrink-0 items-center">
        {itemsFor(role).map(({ key, icon: Icon }) => {
          const href = `/w/${slug}/${key}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          const count = key === "deck" ? pending : 0;
          return (
            <Link
              key={key}
              href={href}
              aria-current={active ? "page" : undefined}
              aria-label={count > 0 ? `${m.nav[key]}, ${m.nav.pending(count)}` : m.nav[key]}
              data-testid={`nav-${key}`}
              className={cn(
                "inline-flex h-5 items-center gap-0.5 rounded-base px-1 transition-opacity active:opacity-60",
                active ? "font-semibold text-text" : "text-muted hover:text-text",
              )}
            >
              <Icon aria-hidden size={20} />
              {/* On a phone only the current place is spelled out; the others keep their icon. */}
              <span className={active ? undefined : "hidden sm:inline"}>{m.nav[key]}</span>
              {count > 0 ? (
                <span data-testid="pending-count" className="text-small font-semibold tabular-nums text-text">
                  {count}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
