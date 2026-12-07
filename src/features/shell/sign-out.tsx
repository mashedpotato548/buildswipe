"use client";

import { useClerk } from "@clerk/nextjs";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { m } from "@/i18n";

/** Only rendered when Clerk is the sign-in provider (it needs its context). */
export function SignOutButton() {
  const { signOut } = useClerk();
  return (
    <Button onClick={() => void signOut({ redirectUrl: "/" })} data-testid="sign-out">
      <LogOut aria-hidden size={20} />
      {m.auth.signOut}
    </Button>
  );
}
