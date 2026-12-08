import "server-only";
import { CommandExitError, NotFoundError, Sandbox } from "e2b";
import { serviceScripts, nodePathScript } from "@/features/preview/services-script";
import { SandboxError, type SandboxLayout, type SandboxProvider } from "./types";

/**
 * Previews on E2B (https://e2b.dev), through its official SDK. One sandbox
 * per preview, made from our template (e2b/template.mjs): Node.js LTS
 * versions, Python, PHP, PostgreSQL, Redis, Git, and an unprivileged `app`
 * account that runs the repository's commands.
 *
 * NOT YET RUN AGAINST E2B (no account at the time of writing): every call
 * below follows the type definitions of the `e2b` package, version 2.67.1.
 */

const ROOT = "/bs";
const APP_USER = "app";

export function createE2bSandbox(config: { apiKey: string; template: string; domain: string }): SandboxProvider {
  const connection = { apiKey: config.apiKey, requestTimeoutMs: 30_000 };

  /** Every call names the sandbox again: a serverless function keeps no connection between requests. */
  async function open(sandboxId: string): Promise<Sandbox> {
    try {
      return await Sandbox.connect(sandboxId, connection);
    } catch (error) {
      throw new SandboxError(error instanceof NotFoundError ? "gone" : "unreachable");
    }
  }

  return {
    name: "e2b",

    async layout(_sandboxId, appPort): Promise<SandboxLayout> {
      const services = serviceScripts({ dataDir: `${ROOT}/data`, postgresPort: 5432, redisPort: 6379, appUser: APP_USER });
      return {
        stateDir: `${ROOT}/state`,
        appDir: `/home/${APP_USER}/repo`,
        ...services,
        useRuntime: (runtime, version) => (runtime === "node" ? nodePathScript(version) : ""),
        appUser: APP_USER,
        // Every port of an E2B sandbox has a public address. The application's must not:
        // only the gate may be reached from outside, so anything else arriving for it is dropped.
        protectPort: (port) =>
          [
            `iptables -I INPUT -p tcp --dport ${port} ! -i lo -j DROP`,
            `if command -v ip6tables > /dev/null; then ip6tables -I INPUT -p tcp --dport ${port} ! -i lo -j DROP || true; fi`,
            'echo "The application port is closed to the outside."',
          ].join("\n"),
        gatePort: appPort === 8080 ? 8081 : 8080,
        gateFile: `${ROOT}/gate.js`,
        gateKeyFile: `${ROOT}/gate.key`,
        gateInsecure: false,
      };
    },

    async create(input) {
      let sandbox: Sandbox;
      try {
        sandbox = await Sandbox.create(config.template, {
          ...connection,
          timeoutMs: input.timeoutMs,
          // Ids only: they help us find a forgotten sandbox, and say nothing about the customer.
          metadata: { previewId: input.previewId, orgId: input.orgId },
          // After the timeout the sandbox sleeps instead of dying, wakes on the next visit,
          // and is deleted for good once it has slept for `retentionMs` (PROMPT_MVP §6.6).
          lifecycle: { onTimeout: "pause", autoResume: true, pausedRetentionMs: input.retentionMs },
          // A service that listens on the loopback address stays private to the sandbox.
          network: { exposeLocalhostPorts: false },
        });
      } catch {
        throw new SandboxError("could not be created");
      }
      await sandbox.commands.run(`install -d -m 755 ${ROOT} ${ROOT}/state ${ROOT}/data`, { user: "root" });
      return { sandboxId: sandbox.sandboxId };
    },

    async writeFile(sandboxId, path, text) {
      const sandbox = await open(sandboxId);
      await sandbox.files.write(path, text, { user: "root" });
      await sandbox.commands.run(`chmod 600 '${path.replace(/'/g, "")}'`, { user: "root" });
    },

    async exec(sandboxId, command, options) {
      const sandbox = await open(sandboxId);
      try {
        const result = await sandbox.commands.run(command, { user: "root", timeoutMs: options?.timeoutMs ?? 20_000 });
        return { exitCode: result.exitCode, stdout: result.stdout };
      } catch (error) {
        if (error instanceof CommandExitError) return { exitCode: error.exitCode, stdout: error.stdout };
        throw new SandboxError("command failed");
      }
    },

    async spawn(sandboxId, command, envs) {
      const sandbox = await open(sandboxId);
      // Detached from this connection: it keeps running after the request that started it has ended.
      await sandbox.commands.run(`nohup setsid bash -c '${command.replace(/'/g, `'\\''`)}' > /dev/null 2>&1 &`, {
        user: "root",
        envs,
        timeoutMs: 20_000,
      });
    },

    url(sandboxId, port) {
      return `https://${port}-${sandboxId}.${config.domain}`;
    },

    cloneSource(repo, token) {
      return {
        cloneUrl: `https://github.com/${repo.owner}/${repo.name}.git`,
        auth: Buffer.from(`x-access-token:${token}`).toString("base64"),
      };
    },

    async keepAlive(sandboxId, timeoutMs) {
      try {
        // `connect` wakes a paused sandbox; `setTimeout` then sets how long it stays awake from now.
        await Sandbox.connect(sandboxId, connection);
        await Sandbox.setTimeout(sandboxId, timeoutMs, connection);
        return "running";
      } catch (error) {
        if (error instanceof NotFoundError) return "gone";
        throw new SandboxError("unreachable");
      }
    },

    async kill(sandboxId) {
      try {
        await Sandbox.kill(sandboxId, connection);
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw new SandboxError("could not be stopped");
      }
    },
  };
}
