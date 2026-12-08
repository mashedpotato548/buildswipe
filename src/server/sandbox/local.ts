import "server-only";
import { execFile, spawn as spawnProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFile, chmod, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { serviceScripts } from "@/features/preview/services-script";
import { SandboxError, type SandboxLayout, type SandboxProvider } from "./types";

/**
 * The stand-in sandbox used by tests: real processes in a folder of this
 * machine. It isolates nothing and is never available on a hosted
 * deployment (see env.ts). What it does prove: the scripts we generate run a
 * real application, and that application receives nothing of ours.
 */

type Ports = { gate: number; postgres: number; redis: number };

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

/**
 * `baseEnv` is the whole environment a "sandbox" process starts with (PATH,
 * and whatever the test names): none of this application's own variables.
 */
export function createLocalSandbox(root: string, baseEnv: Record<string, string>): SandboxProvider {
  const bareEnv = (dir: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv =>
    ({ ...baseEnv, LANG: "C.UTF-8", HOME: path.join(dir, "home"), ...extra }) as unknown as NodeJS.ProcessEnv;

  const boxDir = (sandboxId: string) => {
    if (!/^[a-z0-9]{16,40}$/.test(sandboxId)) throw new SandboxError("unknown sandbox");
    return path.join(root, "boxes", sandboxId);
  };
  const ports = async (sandboxId: string): Promise<Ports> =>
    JSON.parse(await readFile(path.join(boxDir(sandboxId), "sandbox.json"), "utf8")) as Ports;

  return {
    name: "local",

    async layout(sandboxId): Promise<SandboxLayout> {
      const dir = boxDir(sandboxId);
      const port = await ports(sandboxId);
      const services = serviceScripts({
        dataDir: path.join(dir, "data"),
        postgresPort: port.postgres,
        redisPort: port.redis,
        appUser: null,
      });
      return {
        stateDir: path.join(dir, "state"),
        appDir: path.join(dir, "app"),
        ...services,
        useRuntime: () => "",
        appUser: null,
        protectPort: () => "",
        gatePort: port.gate,
        gateFile: path.join(dir, "gate.js"),
        gateKeyFile: path.join(dir, "gate.key"),
        gateInsecure: true,
      };
    },

    async create() {
      const sandboxId = randomBytes(12).toString("hex");
      const dir = boxDir(sandboxId);
      await mkdir(path.join(dir, "state"), { recursive: true });
      await mkdir(path.join(dir, "data"), { recursive: true });
      await mkdir(path.join(dir, "home"), { recursive: true });
      // PostgreSQL runs under its own account and must be able to walk down to its folder.
      for (const folder of [root, path.join(root, "boxes"), dir, path.join(dir, "data")]) await chmod(folder, 0o755);
      const found: Ports = { gate: await freePort(), postgres: await freePort(), redis: await freePort() };
      await writeFile(path.join(dir, "sandbox.json"), JSON.stringify(found));
      return { sandboxId };
    },

    async writeFile(sandboxId, file, text) {
      const dir = boxDir(sandboxId);
      if (!path.resolve(file).startsWith(dir + path.sep)) throw new SandboxError("path outside the sandbox");
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text, { mode: 0o600 });
    },

    exec(sandboxId, command, options) {
      const cwd = boxDir(sandboxId);
      return new Promise((resolve) => {
        execFile(
          "bash",
          ["-c", command],
          { cwd, env: bareEnv(cwd), timeout: options?.timeoutMs ?? 20_000, maxBuffer: 8 * 1024 * 1024 },
          (error, stdout) => {
            const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
            resolve({ exitCode: code, stdout });
          },
        );
      });
    },

    async spawn(sandboxId, command, envs) {
      const cwd = boxDir(sandboxId);
      const child = spawnProcess("bash", ["-c", command], {
        cwd,
        env: bareEnv(cwd, envs),
        detached: true,
        stdio: "ignore",
      });
      child.unref();
      // The process group, so that `kill` can end everything it started.
      if (child.pid) await appendFile(path.join(cwd, "pids"), `${child.pid}\n`);
    },

    url(sandboxId, port) {
      boxDir(sandboxId);
      return `http://127.0.0.1:${port}`;
    },

    cloneSource(repo) {
      // A plain Git repository on this disk, prepared by the test.
      return { cloneUrl: `file://${path.join(root, "repos", repo.owner, repo.name)}`, auth: "" };
    },

    async keepAlive(sandboxId) {
      try {
        await stat(boxDir(sandboxId));
        return "running";
      } catch {
        return "gone";
      }
    },

    async kill(sandboxId) {
      const dir = boxDir(sandboxId);
      const pids = await readFile(path.join(dir, "pids"), "utf8").catch(() => "");
      for (const line of pids.split("\n")) {
        const pid = Number(line);
        if (!Number.isInteger(pid) || pid <= 1) continue;
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          // Already gone.
        }
      }
      // Services that detached themselves (PostgreSQL, Redis) carry the folder in their command line.
      await new Promise<void>((resolve) => execFile("pkill", ["-9", "-f", dir], () => resolve()));
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    },
  };
}
