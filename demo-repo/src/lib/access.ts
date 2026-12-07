// Everything requires a session unless it is listed here. New pages and
// routes are therefore protected by default (see src/proxy.ts).
const PUBLIC_PATHS = ["/login", "/auth/sign-in", "/api/health"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname);
}
