/** Small, shared input rules. Pure. */

export const WORKSPACE_NAME_MAX = 60;
export const EMAIL_MAX = 254;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Deliberately simple: one @, something on both sides, a dot in the domain, no spaces. */
export function isEmail(value: string): boolean {
  return value.length <= EMAIL_MAX && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function cleanWorkspaceName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

const RESERVED_SLUGS = new Set(["new", "api", "admin", "settings", "w"]);

/** "Acme CRM, SARL" → "acme-crm-sarl". Falls back to "workspace" for names with no Latin letters or digits. */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  if (!slug || RESERVED_SLUGS.has(slug)) return "workspace";
  return slug;
}
