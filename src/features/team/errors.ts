import { m } from "@/i18n";

/** The sentence shown for an error code returned by our API. */
export function errorSentence(code: string): string {
  const known = m.team.errors as Record<string, string>;
  return known[code] ?? m.team.errors.generic;
}
