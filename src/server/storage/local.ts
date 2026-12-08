import "server-only";
import { createHmac } from "node:crypto";
import { rm, stat } from "node:fs/promises";
import path from "node:path";
import { assertKey, type StorageProvider } from "./types";

/**
 * A stand-in for tests: files in a folder, served by the small server in
 * tests/support/fake-storage.mjs, which checks the same signatures. Never
 * used on a hosted deployment (see env.ts).
 */
export function localSignature(secret: string, parts: readonly (string | number)[]): string {
  return createHmac("sha256", secret).update(parts.join("\n")).digest("base64url");
}

export function createLocalStorage(config: { dir: string; url: string; secret: string }): StorageProvider {
  const file = (key: string) => path.join(config.dir, ...key.split("/"));
  return {
    name: "local",

    async signUpload({ key, contentType, maxBytes, expiresAt }) {
      assertKey(key);
      const exp = Math.floor(expiresAt.getTime() / 1000);
      const query = new URLSearchParams({ exp: String(exp), max: String(maxBytes), type: contentType, sig: localSignature(config.secret, ["put", key, exp, maxBytes, contentType]) });
      return { url: `${config.url}/files/${key}?${query}`, method: "PUT", headers: { "content-type": contentType } };
    },

    async signReads(keys, expiresAt) {
      const exp = Math.floor(expiresAt.getTime() / 1000);
      const links = new Map<string, string>();
      for (const key of keys) {
        assertKey(key);
        links.set(key, `${config.url}/files/${key}?${new URLSearchParams({ exp: String(exp), sig: localSignature(config.secret, ["get", key, exp]) })}`);
      }
      return links;
    },

    async head(key) {
      assertKey(key);
      try {
        const found = await stat(file(key));
        return found.isFile() ? { size: found.size } : null;
      } catch {
        return null;
      }
    },

    async remove(keys) {
      for (const key of keys) {
        assertKey(key);
        await rm(file(key), { force: true });
      }
    },
  };
}
