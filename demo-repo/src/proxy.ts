import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath } from "@/lib/access";
import { getSessionSecret } from "@/lib/env";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

// Runs before every page and route (Next.js calls this file "proxy"; it was
// "middleware" in older versions). Requests without a valid session cookie
// stop here, so a new page or API route is protected without extra code.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (verifySessionToken(token, getSessionSecret())) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  // Static assets carry no data and must load on the sign-in page too.
  matcher: ["/((?!_next/static|_next/image|icon.svg).*)"],
};
