import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";

/** Ends whatever the stand-in sandboxes left running and removes their folder, and the stand-in storage's files. */
export default function teardown(): void {
  const dir = process.env.E2E_SANDBOX_DIR;
  if (!dir || !dir.includes("bs-e2e-sandbox-")) return;
  try {
    execFileSync("pkill", ["-9", "-f", dir]);
  } catch {
    // Nothing was left running.
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  const storage = process.env.E2E_STORAGE_DIR;
  if (storage?.includes("bs-e2e-storage-")) rmSync(storage, { recursive: true, force: true });
}
