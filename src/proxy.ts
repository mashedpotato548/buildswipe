import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

/**
 * Lets Clerk read the session on each request. Nothing is protected here:
 * every page and route checks access itself, next to the data it serves.
 * Until the sign-in keys are set, requests simply pass through.
 */
const configured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() && process.env.CLERK_SECRET_KEY?.trim(),
);

export default configured ? clerkMiddleware() : () => NextResponse.next();

export const config = {
  matcher: [
    // Everything except Next.js internals, static files, and the public pages
    // that need no session (sample deck, design system, setup checklist).
    "/((?!_next|sample|design|setup|demo/|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|mp4)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/(.*)",
  ],
};
