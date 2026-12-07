import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Every table that belongs to a workspace carries `org_id`, and every query on
 * it goes through a `Scope` (src/server/tenant.ts) that sets that filter.
 */

const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

export const roleEnum = pgEnum("role", ["admin", "validator", "requester"]);

/**
 * How the agents authenticate with Claude in a workspace's repositories
 * (PROMPT_MVP §5.1): each Requester's own subscription token, kept as a
 * GitHub Actions secret, or one API key secret owned by the customer. Either
 * way the value lives in GitHub and never comes near this database.
 */
export const credentialModeEnum = pgEnum("credential_mode", ["subscription", "api_key"]);

/** One row per person. `auth_id` is the id given by the sign-in provider. */
export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  authId: text("auth_id").notNull().unique(),
  /** Lower-cased, and only ever a verified address. */
  email: text("email").notNull(),
  name: text("name"),
  notifyPush: boolean("notify_push").default(true).notNull(),
  notifyEmail: boolean("notify_email").default(true).notNull(),
  /** Quiet hours, in minutes after midnight in `time_zone`. Both null = none. */
  quietStart: smallint("quiet_start"),
  quietEnd: smallint("quiet_end"),
  timeZone: text("time_zone").default("UTC").notNull(),
  createdAt: createdAt(),
});

export const orgs = pgTable("orgs", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  credentialMode: credentialModeEnum("credential_mode").default("subscription").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("memberships_org_user_uq").on(t.orgId, t.userId),
    index("memberships_user_idx").on(t.userId),
  ],
);

/**
 * An invitation is addressed to an e-mail. There is no secret link: only the
 * person who proves they own that address (verified at sign-in) can accept.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: roleEnum("role").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    // One open invitation per address and workspace.
    uniqueIndex("invitations_open_uq")
      .on(t.orgId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
    index("invitations_email_idx").on(t.email),
  ],
);

/** A browser or installed app that agreed to receive push notifications. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

/**
 * What we told whom. `dedupe_key` is unique per recipient, which is what
 * guarantees at most one notification per state change (PROMPT_MVP §6.11).
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    url: text("url").notNull(),
    /** null = pushed (or nothing to push to); otherwise why it was held back. */
    heldBack: text("held_back"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_uq").on(t.userId, t.dedupeKey),
    index("notifications_user_recent_idx").on(t.userId, t.kind, t.createdAt),
  ],
);

/** Append-only record of who did what (PROMPT_MVP §6.12). Never updated. */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    detail: jsonb("detail").$type<Record<string, string | number | boolean | null>>(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_events_org_idx").on(t.orgId, t.createdAt)],
);

/** Fixed-window counters behind the rate limits (PROMPT_MVP §7). */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

/** What we last saw on GitHub for a repository. Refreshed on demand and by webhooks. */
export type RepoFacts = {
  /** Our GitHub App can reach the repository right now. */
  reachable: boolean;
  /** Version of each workflow file found on the default branch; null when absent. */
  buildWorkflow: number | null;
  qaWorkflow: number | null;
  defaultBranchProtected: boolean | null;
};

/** A GitHub repository connected to a workspace. */
export const repos = pgTable(
  "repos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    /** GitHub's ids: the installation of our App, and the repository. */
    installationId: bigint("installation_id", { mode: "number" }).notNull(),
    githubRepoId: bigint("github_repo_id", { mode: "number" }).notNull(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    defaultBranch: text("default_branch").notNull(),
    isPrivate: boolean("is_private").notNull(),
    connectedBy: uuid("connected_by").references(() => users.id, { onDelete: "set null" }),
    setupPrNumber: integer("setup_pr_number"),
    setupPrUrl: text("setup_pr_url"),
    facts: jsonb("facts").$type<RepoFacts>(),
    factsAt: timestamp("facts_at", { withTimezone: true }),
    /** Set when the Admin disconnects it, or GitHub tells us the App lost access. */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    // A repository belongs to one workspace at a time.
    uniqueIndex("repos_github_uq").on(t.githubRepoId).where(sql`${t.removedAt} is null`),
    index("repos_org_idx").on(t.orgId),
    index("repos_installation_idx").on(t.installationId),
  ],
);

/**
 * Proof, valid for a few minutes, that GitHub itself told us this person
 * administers this repository. Written only from GitHub's answer to the
 * person's own authorization; it is what allows connecting the repository.
 */
export const githubRepoGrants = pgTable(
  "github_repo_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    installationId: bigint("installation_id", { mode: "number" }).notNull(),
    githubRepoId: bigint("github_repo_id", { mode: "number" }).notNull(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    defaultBranch: text("default_branch").notNull(),
    isPrivate: boolean("is_private").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("github_repo_grants_uq").on(t.userId, t.githubRepoId)],
);

/**
 * Which GitHub Actions secret holds a member's Claude credential in a
 * repository. Only the NAME of the secret is stored. `status` is the outcome
 * of the last "Run a test".
 */
export const claudeLinks = pgTable(
  "claude_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    secretName: text("secret_name").notNull(),
    /** untested | testing | ok | failed */
    status: text("status").default("untested").notNull(),
    /** Why the last test failed (a code from src/features/github/run-result.ts). */
    failure: text("failure"),
    /** Changes at every test: it names the run we are waiting for. */
    checkRef: text("check_ref"),
    runId: bigint("run_id", { mode: "number" }),
    runUrl: text("run_url"),
    requestedAt: timestamp("requested_at", { withTimezone: true }),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("claude_links_repo_user_uq").on(t.repoId, t.userId),
    index("claude_links_org_idx").on(t.orgId),
    index("claude_links_check_idx").on(t.checkRef),
  ],
);

/** GitHub delivery ids already handled: a webhook received twice changes nothing (§6.8). */
export const webhookDeliveries = pgTable("webhook_deliveries", {
  deliveryId: text("delivery_id").primaryKey(),
  event: text("event").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
});
