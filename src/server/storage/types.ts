/**
 * Where files made for people live: QA recordings and the images attached to
 * a request (PROMPT_MVP §5 and §7). Nothing in it is public. A file comes in
 * through a link that accepts that one upload for a short time, and goes out
 * through a link that works for a few minutes, handed only to a member of
 * the workspace it belongs to.
 *
 * Two implementations: Vercel Blob (a private store) in production, and a
 * local stand-in for tests that is refused on any hosted deployment.
 */
export type UploadTicket = {
  url: string;
  method: "PUT";
  /** Headers the upload must carry. They hold no secret: the authority is in the URL's signature. */
  headers: Record<string, string>;
};

export type StoredObject = { size: number };

export interface StorageProvider {
  readonly name: "vercel-blob" | "local";
  /** A link that accepts one file at `key`, of this type and at most this size, until `expiresAt`. */
  signUpload(input: { key: string; contentType: string; maxBytes: number; expiresAt: Date; retentionDays: number }): Promise<UploadTicket>;
  /** Short-lived links to read these files, by key. */
  signReads(keys: readonly string[], expiresAt: Date): Promise<Map<string, string>>;
  /** What is stored at `key`, or `null`. */
  head(key: string): Promise<StoredObject | null>;
  remove(keys: readonly string[]): Promise<void>;
}

/** Something went wrong on the provider's side. The message is ours, never the provider's raw text. */
export class StorageError extends Error {
  constructor(what: string) {
    super(`Storage: ${what}`);
    this.name = "StorageError";
  }
}

/** Keys are built by our code from ids and fixed names; this keeps anything else out. */
export function assertKey(key: string): void {
  if (!/^[a-z0-9][a-z0-9/._-]{0,200}$/.test(key) || key.includes("..") || key.includes("//")) throw new StorageError("unexpected key");
}
