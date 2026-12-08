import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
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
  /** Demo mode (PROMPT_MVP §6.13): when an Admin loaded the sample cards into this deck; `null` when off. */
  demoAt: timestamp("demo_at", { withTimezone: true }),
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
    /** Globs the coding agent must never change (PROMPT_MVP §6.10). `null` means our defaults. */
    protectedPaths: jsonb("protected_paths").$type<string[]>(),
    /** Filmed QA after each build (PROMPT_MVP §6.10). */
    qaEnabled: boolean("qa_enabled").notNull().default(true),
    /** What a tester needs to know to use the preview (a test account, for instance). Data for the QA agent, never instructions. */
    qaNotes: text("qa_notes"),
    /** How a Validator's merge is done on GitHub (PROMPT_MVP §6.9): "squash", "merge" or "rebase". */
    mergeMethod: text("merge_method").notNull().default("squash"),
    /** The largest change one request may publish, in changed lines (PROMPT_MVP §6.10). `null` means our default. */
    maxDiffLines: integer("max_diff_lines"),
    /** Who may decide on this repository's cards, among the people who review. `null` means all of them. */
    validatorIds: jsonb("validator_ids").$type<string[]>(),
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

/**
 * A run we started in a customer's GitHub Actions and are waiting for
 * (step 4: the preview configuration agent; later: build and QA). The
 * workflow fetches `context` and posts its result with a short-lived token
 * signed for this one job.
 */
export const workflowJobs = pgTable(
  "workflow_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** The request this run works for, when it is a build. */
    requestId: uuid("request_id").references((): AnyPgColumn => requests.id, { onDelete: "cascade" }),
    /** Random; appears in the run's title on GitHub so its webhook finds the job. */
    ref: text("ref").notNull(),
    status: text("status").notNull().default("running"),
    failure: text("failure"),
    runId: bigint("run_id", { mode: "number" }),
    runUrl: text("run_url"),
    /** What the workflow may read. Data for the agent, never instructions. */
    context: jsonb("context").$type<Record<string, unknown>>().notNull().default({}),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("workflow_jobs_ref_uq").on(t.ref), index("workflow_jobs_repo_idx").on(t.repoId, t.kind)],
);

/**
 * How to run a repository's application in a sandbox (PROMPT_MVP §6.3):
 * proposed by the configuration agent or written by hand, reviewed by the CTO.
 */
export const previewConfigs = pgTable(
  "preview_configs",
  {
    repoId: uuid("repo_id")
      .primaryKey()
      .references(() => repos.id, { onDelete: "cascade" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    /** Validated with previewConfigSchema before it is stored. */
    config: jsonb("config").$type<Record<string, unknown>>(),
    source: text("source").notNull().default("manual"),
    /** The latest run of the configuration agent. */
    jobId: uuid("job_id").references(() => workflowJobs.id, { onDelete: "set null" }),
    /** Outcome of the last "Test preview" with this exact configuration. */
    testedAt: timestamp("tested_at", { withTimezone: true }),
    healthy: boolean("healthy"),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("preview_configs_org_idx").on(t.orgId)],
);

/**
 * Test values typed by the CTO for a preview. Encrypted before they reach
 * this table (src/server/crypto.ts) and never sent back to a browser.
 */
export const previewValues = pgTable(
  "preview_values",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    ciphertext: text("ciphertext").notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("preview_values_repo_name_uq").on(t.repoId, t.name), index("preview_values_org_idx").on(t.orgId)],
);

/** One sandbox running one branch of one repository. */
export const previews = pgTable(
  "previews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    /** "test": the CTO's "Test preview" on the default branch. "request": the branch of one request. */
    kind: text("kind").notNull().default("test"),
    requestId: uuid("request_id").references((): AnyPgColumn => requests.id, { onDelete: "cascade" }),
    ref: text("ref").notNull(),
    status: text("status").notNull().default("starting"),
    phase: text("phase").notNull().default("sandbox"),
    failure: text("failure"),
    sandboxId: text("sandbox_id"),
    /** Key of this preview's gate, encrypted. It opens this preview only. */
    gateKey: text("gate_key").notNull(),
    /** The configuration this preview was started with. */
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    startedBy: uuid("started_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    stoppedAt: timestamp("stopped_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  },
  (t) => [
    index("previews_repo_idx").on(t.repoId, t.createdAt),
    index("previews_org_status_idx").on(t.orgId, t.status),
    index("previews_request_idx").on(t.requestId),
  ],
);

/** The end of each phase's output, with the CTO's test values masked. */
export const previewLogs = pgTable(
  "preview_logs",
  {
    previewId: uuid("preview_id")
      .notNull()
      .references(() => previews.id, { onDelete: "cascade" }),
    phase: text("phase").notNull(),
    text: text("text").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.previewId, t.phase] })],
);

/**
 * A request: what a Requester asked for, its confirmed sheet, and where its
 * work stands. `status` only ever changes through the state machine in
 * src/features/requests/machine.ts.
 */
export const requests = pgTable(
  "requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    /** Counted per workspace: "request #12". */
    number: integer("number").notNull(),
    requesterId: uuid("requester_id").references(() => users.id, { onDelete: "set null" }),
    /** The Requester's own words. Untrusted text, like everything typed by a person. */
    text: text("text").notNull(),
    status: text("status").notNull().default("draft"),
    /** Validated with specSchema before it is stored. */
    spec: jsonb("spec").$type<Record<string, unknown>>(),
    specSource: text("spec_source"),
    questions: jsonb("questions").$type<string[]>().notNull().default([]),
    answers: jsonb("answers").$type<{ question: string; answer: string }[]>().notNull().default([]),
    branch: text("branch"),
    pullNumber: integer("pull_number"),
    pullUrl: text("pull_url"),
    /** The commit the agent last pushed, read from GitHub. */
    headSha: text("head_sha"),
    /** The agent's own account of its work, cleaned. Shown to people, never used as instructions. */
    report: jsonb("report").$type<Record<string, unknown>>(),
    /** How many times a change was asked after the first build. */
    round: integer("round").notNull().default(0),
    failure: text("failure"),
    /** Short facts about the failure (protected files touched, for instance). */
    failureDetail: jsonb("failure_detail").$type<string[]>(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /**
     * What the Validators' card shows of the pull request, as last read on
     * GitHub (files, size, checks, "What changes"). `cardAt` null: read again
     * at the next look.
     */
    card: jsonb("card").$type<Record<string, unknown>>(),
    cardAt: timestamp("card_at", { withTimezone: true }),
    /** How the request ended: "merge", "reject", or "mergedOnGithub" / "closedOnGithub" when it happened there. */
    decision: text("decision"),
    /** The Validator who decided. Null when the pull request was merged or closed on GitHub itself. */
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    /** One of REJECT_REASONS, and the Validator's own words. Shown to the Requester; never instructions. */
    decisionReason: text("decision_reason"),
    decisionNote: text("decision_note"),
  },
  (t) => [
    uniqueIndex("requests_org_number_uq").on(t.orgId, t.number),
    index("requests_org_status_idx").on(t.orgId, t.status),
    index("requests_repo_idx").on(t.repoId),
    index("requests_requester_idx").on(t.requesterId),
  ],
);

/**
 * One decision of a Validator on a card (PROMPT_MVP §6.9). `id` is made by
 * the deck on the device and sent with the decision: a decision that arrives
 * twice (a retry, a page closed mid-flight) is carried out once, and answered
 * the same way both times.
 */
export const decisions = pgTable(
  "decisions",
  {
    requestId: uuid("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    round: integer("round").notNull(),
    /** Null while the decision is being carried out; then "done", "blocked" or "gone". */
    outcome: text("outcome"),
    blockers: jsonb("blockers").$type<Record<string, unknown>[]>(),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.id] }), index("decisions_org_idx").on(t.orgId, t.createdAt)],
);

/** What a person asked the agent to change after seeing its work. */
export const requestFeedback = pgTable(
  "request_feedback",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    requestId: uuid("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    /** "requester" or "validator". */
    kind: text("kind").notNull(),
    text: text("text").notNull(),
    round: integer("round").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("request_feedback_request_idx").on(t.requestId, t.createdAt)],
);

/**
 * One filmed QA run of a request (PROMPT_MVP §6.7). The recordings live in
 * the file storage under a path built from these ids; this row holds the
 * verdicts and the timed steps, cleaned before they were stored.
 */
export const qaRuns = pgTable(
  "qa_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    requestId: uuid("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => workflowJobs.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    /** The commit that was tested. */
    headSha: text("head_sha"),
    /** "running", "done" (a report came back) or "failed" (the run produced no report). */
    status: text("status").notNull().default("running"),
    failure: text("failure"),
    /** The acceptance criteria of the sheet when the run started, in order. */
    criteria: jsonb("criteria").$type<string[]>().notNull(),
    /** One outcome per criterion once the run is over. */
    outcomes: jsonb("outcomes").$type<Record<string, unknown>[]>(),
    minutes: integer("minutes").notNull(),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("qa_runs_job_uq").on(t.jobId), index("qa_runs_request_idx").on(t.requestId, t.createdAt)],
);

/** An image a Requester attached to a request (PROMPT_MVP §6.4). The file itself is in the file storage. */
export const requestAttachments = pgTable(
  "request_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    requestId: uuid("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    /** A cleaned file name, shown to people. Never used as a path. */
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    /** "pending" until we have seen the file in the storage, then "stored". */
    status: text("status").notNull().default("pending"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("request_attachments_request_idx").on(t.requestId, t.createdAt)],
);
