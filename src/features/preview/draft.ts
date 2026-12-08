import { CONFIG_VERSION, type EnvSource, type Generator, type PreviewConfig } from "./config";

/**
 * The review form edits text; the configuration has numbers, lists and
 * nulls. These two functions go from one to the other. The server validates
 * the result again: nothing here is trusted.
 */
export type EnvDraft = { name: string; source: EnvSource; generator: Generator; value: string; note: string };

export type ConfigDraft = {
  supported: boolean;
  unsupportedReason: string;
  runtime: PreviewConfig["runtime"];
  runtimeVersion: string;
  workdir: string;
  install: string;
  /** One command per line. */
  setup: string;
  build: string;
  start: string;
  port: string;
  healthPath: string;
  services: PreviewConfig["services"];
  env: EnvDraft[];
};

/** A starting point for a configuration written by hand: the most common Node.js application. */
export const BLANK_CONFIG: PreviewConfig = {
  version: CONFIG_VERSION,
  supported: true,
  unsupportedReason: "",
  runtime: "node",
  runtimeVersion: "22",
  workdir: ".",
  install: "npm ci",
  setup: [],
  build: "npm run build",
  start: "npm start",
  port: 3000,
  healthPath: "/",
  services: [],
  env: [{ name: "PORT", source: "generated", generator: "port", note: "" }],
};

export function toDraft(config: PreviewConfig): ConfigDraft {
  return {
    supported: config.supported,
    unsupportedReason: config.unsupportedReason,
    runtime: config.runtime,
    runtimeVersion: config.runtimeVersion,
    workdir: config.workdir,
    install: config.install ?? "",
    setup: config.setup.join("\n"),
    build: config.build ?? "",
    start: config.start,
    port: String(config.port),
    healthPath: config.healthPath,
    services: [...config.services],
    env: config.env.map((env) => ({
      name: env.name,
      source: env.source,
      generator: env.generator ?? "random_secret",
      value: env.value ?? "",
      note: env.note,
    })),
  };
}

export function fromDraft(draft: ConfigDraft): Record<string, unknown> {
  const line = (text: string) => (text.trim().length > 0 ? text.trim() : null);
  return {
    version: CONFIG_VERSION,
    supported: draft.supported,
    unsupportedReason: draft.supported ? "" : draft.unsupportedReason,
    runtime: draft.runtime,
    runtimeVersion: draft.runtimeVersion.trim(),
    workdir: draft.workdir.trim() || ".",
    install: line(draft.install),
    setup: draft.setup
      .split("\n")
      .map((command) => command.trim())
      .filter((command) => command.length > 0),
    build: line(draft.build),
    start: draft.start.trim(),
    port: Number(draft.port),
    healthPath: draft.healthPath.trim() || "/",
    services: draft.services,
    env: draft.env.map((env) => ({
      name: env.name.trim(),
      source: env.source,
      ...(env.source === "generated" ? { generator: env.generator } : {}),
      ...(env.source === "fixed" ? { value: env.value } : {}),
      note: env.note.trim(),
    })),
  };
}

export const sameDraft = (a: ConfigDraft, b: ConfigDraft) => JSON.stringify(fromDraft(a)) === JSON.stringify(fromDraft(b));
