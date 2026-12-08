import type { SandboxProfile } from "@/features/preview/run-script";

/**
 * A place where a customer's application runs, apart from our own systems
 * (PROMPT_MVP §7: a sandbox receives the repository's code and its preview
 * configuration, nothing else). Two implementations: E2B in production, and
 * a local stand-in for tests that is refused on any hosted deployment.
 *
 * Every call is short: the long work (install, build) runs in the background
 * inside the sandbox and reports through a status file.
 */
export type ExecResult = { exitCode: number; stdout: string };

export type SandboxState = "running" | "gone";

export type SandboxLayout = SandboxProfile & {
  /** The only port meant to be reached from outside: the gate in front of the application. */
  gatePort: number;
  gateFile: string;
  gateKeyFile: string;
  /** True when the preview is served over plain HTTP (local stand-in): the gate's cookie cannot be `Secure`. */
  gateInsecure: boolean;
  databaseUrl: string;
  redisUrl: string;
};

export interface SandboxProvider {
  readonly name: "e2b" | "local";
  /** Paths, ports and commands of one sandbox. `appPort` lets the gate avoid the application's port. */
  layout(sandboxId: string, appPort: number): Promise<SandboxLayout>;

  create(input: { previewId: string; orgId: string; timeoutMs: number; retentionMs: number }): Promise<{ sandboxId: string }>;
  /** Writes a file only the sandbox's privileged account can read. */
  writeFile(sandboxId: string, path: string, text: string): Promise<void>;
  /** Runs a short privileged command and waits for it. Never throws for a non-zero exit. */
  exec(sandboxId: string, command: string, options?: { timeoutMs?: number }): Promise<ExecResult>;
  /** Starts a privileged command and returns at once. `envs` exist for that process only. */
  spawn(sandboxId: string, command: string, envs?: Record<string, string>): Promise<void>;
  /** The public address of a port, without a trailing slash. */
  url(sandboxId: string, port: number): string;
  /** Where `git clone` reads the code from, and the HTTP credential it sends (never written to disk). */
  cloneSource(repo: { owner: string; name: string }, token: string): { cloneUrl: string; auth: string };
  /** Wakes the sandbox if it was paused and keeps it awake for this long from now. */
  keepAlive(sandboxId: string, timeoutMs: number): Promise<SandboxState>;
  kill(sandboxId: string): Promise<void>;
}

/** Something went wrong on the provider's side. The message is ours, never the provider's raw text. */
export class SandboxError extends Error {
  constructor(what: string) {
    super(`Sandbox: ${what}`);
    this.name = "SandboxError";
  }
}
