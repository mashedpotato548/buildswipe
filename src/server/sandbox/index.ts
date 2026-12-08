import "server-only";
import { sandboxConfig } from "../env";
import { AppError } from "../errors";
import { createE2bSandbox } from "./e2b";
import { createLocalSandbox } from "./local";
import type { SandboxProvider } from "./types";

/** The sandbox provider of this deployment, or `null` when previews are not set up. */
export function getSandboxProvider(): SandboxProvider | null {
  const config = sandboxConfig();
  if (!config) return null;
  return config.provider === "local" ? createLocalSandbox(config.dir, config.env) : createE2bSandbox(config);
}

export function requireSandboxProvider(): SandboxProvider {
  const provider = getSandboxProvider();
  if (!provider) throw new AppError("notConfigured");
  return provider;
}
