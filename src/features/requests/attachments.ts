import { oneLine } from "./spec";

/**
 * Images a Requester attaches to a request (PROMPT_MVP §6.4): screenshots or
 * mock-ups that show what they mean. Optional, a few, small. The coding
 * agent gets them as files next to its task; they are data, like the words.
 */
export const ATTACHMENT_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const;
export type AttachmentType = keyof typeof ATTACHMENT_TYPES;

export const ATTACHMENT_LIMITS = { count: 3, bytes: 5 * 1024 * 1024, name: 80 } as const;
/** Kept as long as a request can reasonably stay open, then deleted by the storage itself. */
export const ATTACHMENT_RETENTION_DAYS = 365;
/** An upload that was asked for and never arrived is forgotten after this long. */
export const ATTACHMENT_PENDING_MS = 15 * 60 * 1000;

export function isAttachmentType(value: string): value is AttachmentType {
  return Object.hasOwn(ATTACHMENT_TYPES, value);
}

/** The name people see. It is never used as a path. */
export function cleanFileName(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? "";
  return oneLine(last.replace(/[<>:"|?*]/g, " "), ATTACHMENT_LIMITS.name) || "image";
}

/** Where the file lives in our storage. Built from ids only. */
export function attachmentKey(input: { orgId: string; requestId: string; id: string; contentType: AttachmentType }): string {
  return `att/${input.orgId}/${input.requestId}/${input.id}.${ATTACHMENT_TYPES[input.contentType]}`;
}

/** The name of the file the coding agent finds in `.buildswipe/attachments`: ours, never the person's. */
export function attachmentFile(position: number, contentType: AttachmentType): string {
  return `image-${position + 1}.${ATTACHMENT_TYPES[contentType]}`;
}
