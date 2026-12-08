/**
 * Protected paths (PROMPT_MVP §6.5 and §6.10): files the coding agent must
 * never change. The agent is told; the server then checks the list of files
 * of every commit before it lets the workflow push, so the rule does not
 * depend on the agent obeying.
 *
 * Patterns are a small, predictable subset of glob: `**` crosses folders,
 * `*` stays inside one name, everything else is literal. A pattern without a
 * slash matches that name in any folder.
 */
export const DEFAULT_PROTECTED = [
  ".github/**",
  ".env",
  ".env.*",
  "**/migrations/**",
  "**/auth/**",
  "**/payment/**",
  "**/payments/**",
  "**/billing/**",
] as const;

export const MAX_PATTERNS = 40;
const PATTERN = /^[A-Za-z0-9_.\-*/@+ ]{1,200}$/;

export function isPattern(value: unknown): value is string {
  return typeof value === "string" && PATTERN.test(value) && !value.startsWith("/") && !value.includes("***") && !value.split("/").includes("..");
}

function toRegExp(pattern: string): RegExp {
  // A bare name ("secrets.yml", ".env.*") protects that name wherever it is.
  const anchored = pattern.includes("/") ? pattern : `**/${pattern}`;
  let source = "";
  for (let index = 0; index < anchored.length; index += 1) {
    const char = anchored[index] ?? "";
    if (char === "*" && anchored[index + 1] === "*") {
      if (anchored[index + 2] === "/") {
        // "**/" also matches no folder at all.
        source += "(?:.*/)?";
        index += 2;
      } else {
        source += ".*";
        index += 1;
      }
    } else if (char === "*") {
      source += "[^/]*";
    } else {
      source += char.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

/** Paths as git prints them: forward slashes, relative to the repository root. */
export function isRepoPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 1_000 &&
    !value.startsWith("/") &&
    // A quote means git escaped the name (odd characters): refused rather than guessed.
    !/[\u0000-\u001f\u007f\\"]/.test(value) &&
    !value.split("/").some((part) => part === ".." || part === "." || part === "")
  );
}

/** The files among `paths` that a protected pattern covers. Case is ignored: `.ENV` is `.env` on some systems. */
export function protectedHits(paths: readonly string[], patterns: readonly string[]): string[] {
  const rules = patterns.filter(isPattern).map((pattern) => toRegExp(pattern.toLowerCase()));
  return paths.filter((path) => rules.some((rule) => rule.test(path.toLowerCase())));
}

/** Our own workflow files and the `.git` folder are protected whatever the settings say. */
export const ALWAYS_PROTECTED = [".github/workflows/**", ".git/**", ".buildswipe/**"] as const;

export function effectivePatterns(patterns: readonly string[] | null | undefined): string[] {
  return [...new Set([...ALWAYS_PROTECTED, ...(patterns ?? DEFAULT_PROTECTED)])];
}
