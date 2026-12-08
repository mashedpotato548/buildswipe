import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import type { PreviewConfig } from "@/features/preview/config";

/** A folder for the local stand-in sandbox: `repos/<owner>/<name>` are Git repositories, `boxes/` the sandboxes. */
export function localSandboxRoot(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(path.join(os.tmpdir(), "bs-sandbox-"));
  return {
    root,
    cleanup: () => {
      try {
        execFileSync("pkill", ["-9", "-f", root]);
      } catch {
        // Nothing was left running.
      }
      rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    },
  };
}

/** Puts a fixture where the stand-in looks for a repository's code, as a real Git repository. */
export function addLocalRepo(root: string, fullName: string, fixtureDir = path.join(__dirname, "fixtures/tiny-app")): void {
  const target = path.join(root, "repos", fullName);
  mkdirSync(target, { recursive: true });
  cpSync(fixtureDir, target, { recursive: true, filter: (source) => !/\/(node_modules|\.next|\.git)(\/|$)/.test(source) });
  const git = (...args: string[]) => execFileSync("git", ["-C", target, "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "Initial commit");
}

/** What the publishing job's `git push` leaves in the repository: a commit on `branch` with these files. */
export function commitLocalBranch(root: string, fullName: string, branch: string, files: Record<string, string>, restart = false): void {
  const target = path.join(root, "repos", fullName);
  const git = (...args: string[]) => execFileSync("git", ["-C", target, "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
  let exists = true;
  try {
    git("rev-parse", "--verify", "--quiet", `refs/heads/${branch}`);
  } catch {
    exists = false;
  }
  // A separate worktree: the files of the default branch never move while a sandbox clones them.
  const tree = mkdtempSync(path.join(os.tmpdir(), "bs-push-"));
  try {
    // `restart`: the job started again from the default branch (a first build, or a test that reuses a name).
    git("worktree", "add", "-q", "--force", ...(exists && !restart ? [tree, branch] : ["-B", branch, tree, "main"]));
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(tree, file)), { recursive: true });
      writeFileSync(path.join(tree, file), text);
    }
    execFileSync("git", ["-C", tree, "add", "-A"], { stdio: "ignore" });
    execFileSync("git", ["-C", tree, "-c", "commit.gpgsign=false", "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "--allow-empty", "-m", "Agent work"], { stdio: "ignore" });
  } finally {
    git("worktree", "remove", "--force", tree);
  }
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

/** The configuration of the tiny fixture application. */
export function tinyConfig(port: number, overrides: Partial<PreviewConfig> = {}): PreviewConfig {
  return {
    version: 1,
    supported: true,
    unsupportedReason: "",
    runtime: "node",
    runtimeVersion: "22",
    workdir: ".",
    install: null,
    setup: ["node setup.js"],
    build: null,
    start: "node server.js",
    port,
    healthPath: "/api/health",
    services: [],
    env: [
      { name: "PORT", source: "generated", generator: "port", note: "" },
      { name: "SESSION_SECRET", source: "generated", generator: "random_secret", note: "" },
      { name: "PUBLIC_URL", source: "generated", generator: "preview_url", note: "" },
      { name: "APP_MODE", source: "fixed", value: "preview", note: "" },
      { name: "API_TOKEN", source: "provided", note: "Test key of the payment sandbox" },
      { name: "ANALYTICS_KEY", source: "disabled", note: "Analytics are off in previews" },
    ],
    ...overrides,
  };
}

/** What a stand-in sandbox process starts with in tests: PATH, and this machine's proxy settings when it has some. */
export function sandboxEnv(): Record<string, string> {
  const env: Record<string, string> = { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin" };
  for (const name of SANDBOX_PASS_ENV) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  return env;
}

export const SANDBOX_PASS_ENV = [
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "npm_config_https_proxy",
  "npm_config_noproxy",
];
