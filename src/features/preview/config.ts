import { z } from "zod";

/**
 * How to run a customer's application in a sandbox (PROMPT_MVP §6.3).
 * Written by the configuration agent, reviewed and corrected by the CTO,
 * stored by us. Everything here is DATA from a repository we do not trust:
 * it is validated, shown to a human, and only ever executed inside the
 * sandbox of that same repository.
 */
export const CONFIG_VERSION = 1;

export const RUNTIMES = ["node", "python", "php"] as const;
export const SERVICES = ["postgres", "redis"] as const;
export type Service = (typeof SERVICES)[number];

/**
 * Where the value of an environment variable comes from:
 * - `generated`: BuildSwipe makes it for each preview (see GENERATORS);
 * - `fixed`: a plain, non-secret value written in the configuration;
 * - `provided`: a TEST value typed by the CTO, encrypted at rest;
 * - `disabled`: left unset, the feature that needs it is off in previews.
 */
export const ENV_SOURCES = ["generated", "fixed", "provided", "disabled"] as const;
export type EnvSource = (typeof ENV_SOURCES)[number];

export const GENERATORS = ["random_secret", "database_url", "redis_url", "preview_url", "port"] as const;
export type Generator = (typeof GENERATORS)[number];

/** One line of shell, as the CTO would type it. No line breaks, no control characters. */
const command = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(/^[^\u0000-\u001f\u007f]+$/);

const envName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);

/** Names the sandbox itself relies on; a configuration may not replace them. */
export const RESERVED_ENV = new Set(["PATH", "HOME", "USER", "SHELL", "PWD", "LD_PRELOAD", "LD_LIBRARY_PATH", "NODE_OPTIONS"]);

export const envVarSchema = z
  .strictObject({
    name: envName,
    source: z.enum(ENV_SOURCES),
    generator: z.enum(GENERATORS).optional(),
    /** Only for `fixed`. Never a secret: it is stored and shown in clear. */
    value: z.string().max(300).regex(/^[^\u0000-\u001f\u007f]*$/).optional(),
    /** One sentence for the CTO: what it is for, or which feature is off. */
    note: z.string().trim().max(200).default(""),
  })
  .superRefine((env, context) => {
    if (RESERVED_ENV.has(env.name)) context.addIssue({ code: "custom", message: "reserved name", path: ["name"] });
    if (env.source === "generated" && !env.generator) context.addIssue({ code: "custom", message: "generator needed", path: ["generator"] });
    if (env.source !== "generated" && env.generator) context.addIssue({ code: "custom", message: "unexpected generator", path: ["generator"] });
    if (env.source === "fixed" && env.value === undefined) context.addIssue({ code: "custom", message: "value needed", path: ["value"] });
    if (env.source !== "fixed" && env.value !== undefined) context.addIssue({ code: "custom", message: "unexpected value", path: ["value"] });
  });
export type EnvVar = z.infer<typeof envVarSchema>;

export const previewConfigSchema = z
  .strictObject({
    version: z.literal(CONFIG_VERSION),
    /** False when the repository cannot be previewed (mobile app, many services, private infrastructure). */
    supported: z.boolean(),
    unsupportedReason: z.string().trim().max(300).default(""),
    runtime: z.enum(RUNTIMES),
    /** Major version, e.g. "22" for Node, "3.12" for Python. */
    runtimeVersion: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/),
    /** Folder of the application inside the repository, "." for the root. */
    workdir: z
      .string()
      .max(200)
      .regex(/^(\.|[A-Za-z0-9_@-][A-Za-z0-9_@./-]*)$/)
      .refine((path) => !path.split("/").includes(".."), "no parent folder")
      .default("."),
    install: command.nullable(),
    /** Migrations and test data, in order. */
    setup: z.array(command).max(6).default([]),
    build: command.nullable(),
    start: command,
    port: z.number().int().min(1024).max(65535),
    /** A page that answers 2xx or 3xx once the application is up. */
    healthPath: z.string().max(200).regex(/^\/(?!\/)[A-Za-z0-9_\-./?=&%]*$/).default("/"),
    services: z.array(z.enum(SERVICES)).max(SERVICES.length).default([]),
    env: z.array(envVarSchema).max(60).default([]),
  })
  .superRefine((config, context) => {
    const names = config.env.map((env) => env.name);
    if (new Set(names).size !== names.length) context.addIssue({ code: "custom", message: "duplicate variable", path: ["env"] });
    if (new Set(config.services).size !== config.services.length) context.addIssue({ code: "custom", message: "duplicate service", path: ["services"] });
    if (!config.supported && config.unsupportedReason.length === 0) {
      context.addIssue({ code: "custom", message: "reason needed", path: ["unsupportedReason"] });
    }
    for (const env of config.env) {
      if (env.generator === "database_url" && !config.services.includes("postgres")) {
        context.addIssue({ code: "custom", message: "postgres service needed", path: ["services"] });
      }
      if (env.generator === "redis_url" && !config.services.includes("redis")) {
        context.addIssue({ code: "custom", message: "redis service needed", path: ["services"] });
      }
    }
  });
export type PreviewConfig = z.infer<typeof previewConfigSchema>;

export type ParsedConfig = { ok: true; config: PreviewConfig } | { ok: false; issues: string[] };

/** Validates what the agent or the form sent. Issues are short paths, safe to show. */
export function parsePreviewConfig(input: unknown): ParsedConfig {
  const parsed = previewConfigSchema.safeParse(input);
  if (parsed.success) return { ok: true, config: parsed.data };
  return { ok: false, issues: [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "config"))].slice(0, 20) };
}

/** The names the CTO still has to give a test value for. */
export function missingValues(config: PreviewConfig, provided: ReadonlySet<string>): string[] {
  return config.env.filter((env) => env.source === "provided" && !provided.has(env.name)).map((env) => env.name);
}

export type SandboxFacts = {
  /** Public address of the preview, without a trailing slash. */
  previewUrl: string;
  databaseUrl: string;
  redisUrl: string;
  /** A random value for this variable. Injected so tests are deterministic. */
  random: (name: string) => string;
};

/**
 * The environment the application starts with. `provided` values come from
 * the encrypted store of this repository; one that is missing stops the
 * preview before anything runs.
 */
export function resolveEnv(
  config: PreviewConfig,
  provided: ReadonlyMap<string, string>,
  facts: SandboxFacts,
): { ok: true; env: Record<string, string> } | { ok: false; missing: string[] } {
  const missing = missingValues(config, new Set(provided.keys()));
  if (missing.length > 0) return { ok: false, missing };
  const env: Record<string, string> = {};
  for (const variable of config.env) {
    if (variable.source === "disabled") continue;
    if (variable.source === "fixed") env[variable.name] = variable.value ?? "";
    else if (variable.source === "provided") env[variable.name] = provided.get(variable.name) ?? "";
    else {
      switch (variable.generator) {
        case "random_secret":
          env[variable.name] = facts.random(variable.name);
          break;
        case "database_url":
          env[variable.name] = facts.databaseUrl;
          break;
        case "redis_url":
          env[variable.name] = facts.redisUrl;
          break;
        case "preview_url":
          env[variable.name] = facts.previewUrl;
          break;
        case "port":
          env[variable.name] = String(config.port);
          break;
      }
    }
  }
  return { ok: true, env };
}

/**
 * The JSON Schema handed to the configuration agent so that its answer has
 * exactly this shape. Kept by hand next to the zod schema (a test compares
 * the two on examples) because the agent needs descriptions, not refinements.
 */
export const PREVIEW_CONFIG_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["version", "supported", "unsupportedReason", "runtime", "runtimeVersion", "workdir", "install", "setup", "build", "start", "port", "healthPath", "services", "env"],
  properties: {
    version: { const: CONFIG_VERSION },
    supported: { type: "boolean", description: "false if this repository cannot run as one web application with at most PostgreSQL and Redis beside it" },
    unsupportedReason: { type: "string", maxLength: 300, description: "one plain sentence when supported is false, else empty" },
    runtime: { enum: RUNTIMES },
    runtimeVersion: { type: "string", description: 'major version, e.g. "22" for Node.js, "3.12" for Python, "8.3" for PHP' },
    workdir: { type: "string", description: 'folder of the web application inside the repository, "." for the root' },
    install: { type: ["string", "null"], description: "one shell command that installs dependencies, e.g. npm ci" },
    setup: { type: "array", maxItems: 6, items: { type: "string" }, description: "database migrations then test data, one shell command each, in order" },
    build: { type: ["string", "null"], description: "one shell command that builds for production, or null" },
    start: { type: "string", description: "one shell command that starts the web server in the foreground, listening on 0.0.0.0 and on the port given below" },
    port: { type: "integer", minimum: 1024, maximum: 65535 },
    healthPath: { type: "string", description: "a path that answers with a 2xx or 3xx status without signing in" },
    services: { type: "array", items: { enum: SERVICES } },
    env: {
      type: "array",
      maxItems: 60,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "source", "note"],
        properties: {
          name: { type: "string" },
          source: { enum: ENV_SOURCES, description: "generated: made by the sandbox; fixed: a non-secret constant; provided: a test value a human must type; disabled: left unset" },
          generator: { enum: GENERATORS, description: "only when source is generated" },
          value: { type: "string", description: "only when source is fixed; never a secret" },
          note: { type: "string", maxLength: 200, description: "what it is for, or which feature is off without it" },
        },
      },
    },
  },
} as const;
