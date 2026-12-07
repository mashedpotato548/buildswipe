import type { Metadata } from "next";
import { SignUp } from "@clerk/nextjs";
import { AuthPage } from "@/features/shell/auth-page";
import { m } from "@/i18n";

export const metadata: Metadata = { title: m.auth.signUpTitle };

export default function SignUpPage() {
  return (
    <AuthPage>
      <SignUp />
    </AuthPage>
  );
}
