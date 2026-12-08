/**
 * The branch of a request (PROMPT_MVP §6.5): `buildswipe/req-<number>-<slug>`.
 * The same pattern is checked again inside the workflow file before anything
 * is checked out or pushed, so keep BRANCH_PATTERN and the workflow in step.
 */
export const BRANCH_PREFIX = "buildswipe/req-";
export const BRANCH_PATTERN = /^buildswipe\/req-[0-9]{1,9}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The same rule as a shell `grep -E` expression, for the workflow file. */
export const BRANCH_GREP = "^buildswipe/req-[0-9]{1,9}-[a-z0-9]+(-[a-z0-9]+)*$";

export function slugify(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug.length > 0 ? slug : "request";
}

export function branchName(number: number, title: string): string {
  return `${BRANCH_PREFIX}${number}-${slugify(title)}`;
}

export function isRequestBranch(value: unknown): value is string {
  return typeof value === "string" && value.length <= 80 && BRANCH_PATTERN.test(value);
}

/**
 * Where the publishing job leaves its commit. The job pushes with its own
 * GitHub Actions token, which can write this repository but starts no other
 * workflow; our server reads the commit there, checks it, and only then moves
 * the request's branch itself.
 */
export const STAGED_PREFIX = "buildswipe/staged/";

export function stagedBranch(branch: string): string {
  return `${STAGED_PREFIX}${branch.slice("buildswipe/".length)}`;
}
