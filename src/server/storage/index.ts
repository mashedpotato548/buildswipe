import "server-only";
import { storageConfig } from "../env";
import { createLocalStorage } from "./local";
import type { StorageProvider } from "./types";
import { createVercelBlobStorage } from "./vercel-blob";

/** The file storage of this deployment, or `null` when none is set up (QA then runs without recordings being kept). */
export function getStorage(): StorageProvider | null {
  const config = storageConfig();
  if (!config) return null;
  return config.provider === "local" ? createLocalStorage(config) : createVercelBlobStorage(config);
}
