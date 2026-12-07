/**
 * The NAME of the GitHub Actions secret that holds a member's Claude token
 * (PROMPT_MVP §5.1). We store names only. The fixed prefix matters: the
 * workflow reads the secret whose name we send, and the prefix is what stops
 * anyone from pointing it at an unrelated secret of the repository.
 */
export const CLAUDE_SECRET_PREFIX = "CLAUDE_TOKEN_";
export const API_KEY_SECRET = "ANTHROPIC_API_KEY";

const NAME = /^CLAUDE_TOKEN_[A-Z0-9_]{1,40}$/;

/** GitHub stores secret names in upper case; we do the same before comparing. */
export function normalizeSecretName(input: string): string {
  return input.trim().toUpperCase();
}

export function isClaudeSecretName(name: string): boolean {
  return NAME.test(name);
}

/** "Sara El Amrani" → CLAUDE_TOKEN_SARA; an e-mail address works too. */
export function suggestSecretName(nameOrEmail: string): string {
  const first = nameOrEmail
    .split("@")[0]!
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .find((part) => part.length > 0);
  const suffix = (first ?? "ME").toUpperCase().slice(0, 20);
  return `${CLAUDE_SECRET_PREFIX}${suffix}`;
}
