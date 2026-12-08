import "server-only";
import { BlobNotFoundError, del, head, issueSignedToken, parseStoreIdFromDelegationToken, presignUrl } from "@vercel/blob";
import { assertKey, StorageError, type StorageProvider } from "./types";

/**
 * The version of the Blob API the installed SDK speaks (`@vercel/blob` 2.9).
 * The upload is done by a plain HTTP PUT from a GitHub runner or a browser,
 * not by the SDK, so it has to say the same version. A test compares this
 * with the installed package.
 */
export const BLOB_API_VERSION = "13";

/**
 * Vercel Blob, private access: a file is readable only with a signed link.
 * Signed links are made in two steps (read in the SDK's types): the Blob API
 * issues a short delegation for one path or operation, then the link for a
 * given file is signed here with it.
 */
export function createVercelBlobStorage(config: { token: string }): StorageProvider {
  const auth = { token: config.token };
  const guard = async <T>(what: string, work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw new StorageError(what);
    }
  };

  return {
    name: "vercel-blob",

    signUpload: ({ key, contentType, maxBytes, expiresAt, retentionDays }) =>
      guard("could not prepare an upload", async () => {
        assertKey(key);
        const limits = { allowedContentTypes: [contentType], maximumSizeInBytes: maxBytes };
        const delegation = await issueSignedToken({ ...auth, pathname: key, operations: ["put"], validUntil: expiresAt.getTime(), ...limits });
        const { presignedUrl } = await presignUrl(delegation, {
          access: "private",
          operation: "put",
          pathname: key,
          addRandomSuffix: false,
          // A second upload to the same place (a job that ran twice) replaces the first.
          allowOverwrite: true,
          ttlDays: retentionDays,
          ...limits,
        });
        return {
          url: presignedUrl,
          method: "PUT",
          headers: {
            "x-api-version": BLOB_API_VERSION,
            "x-vercel-blob-store-id": parseStoreIdFromDelegationToken(delegation.delegationToken),
            "x-vercel-blob-access": "private",
            "x-content-type": contentType,
          },
        };
      }),

    signReads: (keys, expiresAt) =>
      guard("could not sign a link", async () => {
        const links = new Map<string, string>();
        if (keys.length === 0) return links;
        for (const key of keys) assertKey(key);
        // One delegation for this answer; each link is then signed for its own file, and a link cannot be turned into another.
        const delegation = await issueSignedToken({ ...auth, pathname: "*", operations: ["get"], validUntil: expiresAt.getTime() });
        for (const key of keys) {
          const { presignedUrl } = await presignUrl(delegation, { access: "private", operation: "get", pathname: key });
          links.set(key, presignedUrl);
        }
        return links;
      }),

    head: (key) =>
      guard("could not read a file's details", async () => {
        assertKey(key);
        try {
          const found = await head(key, auth);
          return { size: found.size };
        } catch (error) {
          if (error instanceof BlobNotFoundError) return null;
          throw error;
        }
      }),

    remove: (keys) =>
      guard("could not delete", async () => {
        for (const key of keys) assertKey(key);
        if (keys.length > 0) await del([...keys], auth);
      }),
  };
}
