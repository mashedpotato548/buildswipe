import type { ChecksState, QaResult, RiskLevel } from "./types";

/**
 * The risk level of a card (PROMPT_MVP §6.9), by fixed rules: the same diff
 * always gives the same answer, and every level comes with its reasons.
 * No AI takes part in this.
 */

export type RiskReason =
  | "protectedPaths"
  | "migrations"
  | "auth"
  | "payment"
  | "qaFailed"
  | "hugeDiff"
  | "config"
  | "ci"
  | "dependencies"
  | "largeDiff"
  | "manyFiles"
  | "noTests"
  | "qaBlocked"
  | "noQa"
  | "checksFailing"
  | "truncated";

const HIGH: readonly RiskReason[] = ["protectedPaths", "migrations", "auth", "payment", "qaFailed", "hugeDiff"];

/** Reasons in the order a Validator should read them: the most serious first. */
const ORDER: readonly RiskReason[] = [
  "qaFailed",
  "protectedPaths",
  "migrations",
  "auth",
  "payment",
  "hugeDiff",
  "checksFailing",
  "qaBlocked",
  "dependencies",
  "config",
  "ci",
  "largeDiff",
  "manyFiles",
  "noTests",
  "noQa",
  "truncated",
];

export const RISK_LIMITS = { largeLines: 300, hugeLines: 800, manyFiles: 15 } as const;

const lower = (path: string) => path.toLowerCase();
const segments = (path: string) => lower(path).split("/");
const base = (path: string) => segments(path).at(-1) ?? "";
const hasSegment = (path: string, test: (segment: string) => boolean) => segments(path).some(test);
/** A word inside a folder or file name: "auth" in "auth", "auth-utils.ts", "useAuth.ts", not in "author.ts". */
const hasWord = (path: string, words: readonly string[]) =>
  path
    .split("/")
    .flatMap((segment) => segment.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/))
    .some((word) => words.includes(word.toLowerCase()));

export function isMigration(path: string): boolean {
  return hasSegment(path, (segment) => segment === "migrations" || segment === "migrate" || segment === "drizzle") || /\.sql$/i.test(path) || base(path) === "schema.prisma";
}

export function isAuth(path: string): boolean {
  return hasWord(path, ["auth", "authentication", "authorization", "login", "logout", "signin", "signup", "session", "sessions", "password", "passwords", "oauth", "sso", "permissions", "middleware"]);
}

export function isPayment(path: string): boolean {
  return hasWord(path, ["payment", "payments", "billing", "checkout", "stripe", "paypal", "invoice", "invoices", "subscription", "subscriptions", "pricing"]);
}

export function isCi(path: string): boolean {
  const p = lower(path);
  return p.startsWith(".github/") || p.startsWith(".circleci/") || p === ".gitlab-ci.yml" || p === "jenkinsfile" || p === "azure-pipelines.yml";
}

const DEPENDENCY_FILES = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "requirements.txt",
  "pyproject.toml",
  "poetry.lock",
  "pipfile",
  "pipfile.lock",
  "composer.json",
  "composer.lock",
  "go.mod",
  "go.sum",
  "gemfile",
  "gemfile.lock",
  "cargo.toml",
  "cargo.lock",
  "pom.xml",
  "build.gradle",
]);

export function isDependencyFile(path: string): boolean {
  return DEPENDENCY_FILES.has(base(path));
}

export function isConfig(path: string): boolean {
  const name = base(path);
  if (isDependencyFile(path) || isCi(path)) return false;
  return (
    name.startsWith(".env") ||
    /\.config\.[a-z]+$/.test(name) ||
    /^(dockerfile|docker-compose\.ya?ml|compose\.ya?ml|vercel\.json|netlify\.toml|tsconfig.*\.json|\.npmrc|procfile|makefile|nginx\.conf)$/.test(name) ||
    hasSegment(path, (segment) => segment === "config" || segment === "settings" || segment === ".buildswipe")
  );
}

export function isTest(path: string): boolean {
  const name = base(path);
  return /\.(test|spec)\.[a-z]+$/.test(name) || /^test_.*\.py$/.test(name) || /_test\.(go|py|rb)$/.test(name) || hasSegment(path, (segment) => ["test", "tests", "__tests__", "spec", "e2e", "cypress"].includes(segment));
}

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|php|rb|go|java|kt|cs|rs|vue|svelte)$/i;

export type RiskInput = {
  files: readonly { path: string; additions: number; deletions: number }[];
  /** Files of the diff that match the repository's protected paths. */
  protectedHits: number;
  additions: number;
  deletions: number;
  /** GitHub listed only part of the files. */
  truncated: boolean;
  checks: ChecksState;
  /** `null`: no filmed test ran on this commit. */
  qa: readonly QaResult[] | null;
};

export function assessRisk(input: RiskInput): { level: RiskLevel; reasons: RiskReason[] } {
  const found = new Set<RiskReason>();
  const paths = input.files.map((file) => file.path);
  const lines = input.additions + input.deletions;

  if (input.protectedHits > 0) found.add("protectedPaths");
  if (paths.some(isMigration)) found.add("migrations");
  if (paths.some(isAuth)) found.add("auth");
  if (paths.some(isPayment)) found.add("payment");
  if (paths.some(isCi)) found.add("ci");
  if (paths.some(isDependencyFile)) found.add("dependencies");
  if (paths.some(isConfig)) found.add("config");

  if (lines > RISK_LIMITS.hugeLines) found.add("hugeDiff");
  else if (lines > RISK_LIMITS.largeLines) found.add("largeDiff");
  if (paths.length > RISK_LIMITS.manyFiles) found.add("manyFiles");
  if (input.truncated) found.add("truncated");

  // Code changed and no test changed with it.
  if (paths.some((path) => CODE.test(path) && !isTest(path)) && !paths.some(isTest)) found.add("noTests");

  if (input.qa === null || input.qa.length === 0) found.add("noQa");
  else {
    if (input.qa.includes("failed")) found.add("qaFailed");
    if (input.qa.includes("blocked")) found.add("qaBlocked");
  }
  if (input.checks === "failing") found.add("checksFailing");

  const reasons = ORDER.filter((reason) => found.has(reason));
  // "No tests in the change" alone is how most small changes look: it is said, without raising the level.
  const weighty = reasons.filter((reason) => reason !== "noTests");
  const level: RiskLevel = reasons.some((reason) => HIGH.includes(reason)) ? "high" : weighty.length > 0 ? "medium" : "low";
  return { level, reasons };
}
