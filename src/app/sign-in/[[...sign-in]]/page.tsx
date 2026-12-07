import type { Metadata } from "next";
import { SignIn } from "@clerk/nextjs";
import { AuthPage } from "@/features/shell/auth-page";
import { m } from "@/i18n";

export const metadata: Metadata = { title: m.auth.signInTitle };

export default function SignInPage() {
  return (
    <AuthPage>
      <SignIn />
    </AuthPage>
  );
}
