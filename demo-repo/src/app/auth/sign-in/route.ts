import { startSession } from "@/lib/auth";
import { parseEmail } from "@/lib/email";
import { seeOther } from "@/lib/http";

// Target of the form on /login. Demo sign-in: any valid e-mail address is
// accepted, there is no password and no e-mail is sent.
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const email = parseEmail(form?.get("email"));
  if (!email) return seeOther("/login?error=invalid-email");

  await startSession(email);
  return seeOther("/orders");
}
