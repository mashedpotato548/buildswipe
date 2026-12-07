const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * Alphabetical order as a reader expects it: case and accents do not move a
 * name ("Épicerie" sorts with the E's, not after Z).
 */
export function compareNames(a: string, b: string): number {
  return collator.compare(a, b);
}
