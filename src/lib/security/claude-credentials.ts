/**
 * Guard for PROMPT_MVP §5.1 and §7: no Claude credential may ever pass through
 * our application. Subscription tokens (from `claude setup-token`) and API
 * keys both start with `sk-ant-`. Any text field or route that receives
 * something shaped like one must refuse it instead of storing it.
 *
 * Anthropic's documentation does not state the prefix of the tokens made by
 * `claude setup-token` (read on 7 December 2026), so the pattern is
 * deliberately broad: anything that starts like an Anthropic secret.
 */
const CLAUDE_CREDENTIAL = /sk-ant-[a-z0-9]{2,12}-[A-Za-z0-9_-]{16,}/i;

export function looksLikeClaudeCredential(text: string): boolean {
  return CLAUDE_CREDENTIAL.test(text);
}

/** True when any string anywhere inside `value` looks like a Claude credential. */
export function containsClaudeCredential(value: unknown): boolean {
  if (typeof value === "string") return looksLikeClaudeCredential(value);
  if (Array.isArray(value)) return value.some(containsClaudeCredential);
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).some(
      ([key, inner]) => looksLikeClaudeCredential(key) || containsClaudeCredential(inner),
    );
  }
  return false;
}
