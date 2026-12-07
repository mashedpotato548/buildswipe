import { endSession } from "@/lib/auth";
import { seeOther } from "@/lib/http";

// Target of the "Sign out" button in the header.
export async function POST() {
  await endSession();
  return seeOther("/login");
}
