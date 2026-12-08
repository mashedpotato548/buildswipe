import { and, asc, eq, lt } from "drizzle-orm";
import {
  ATTACHMENT_LIMITS,
  ATTACHMENT_PENDING_MS,
  ATTACHMENT_RETENTION_DAYS,
  attachmentFile,
  attachmentKey,
  cleanFileName,
  isAttachmentType,
  type AttachmentType,
} from "@/features/requests/attachments";
import { requestAttachments } from "../db/schema";
import type { Db, DbOrTx } from "../db/types";
import { AppError } from "../errors";
import type { StorageProvider, UploadTicket } from "../storage/types";

/**
 * The images of a request. The file never passes through our server: the
 * browser sends it straight to the storage through a link that accepts that
 * one file, and we believe it is there only after seeing it there.
 *
 * Nothing here checks who is asking: the request service does, and hands the
 * request it found for that person.
 */
type Owner = { id: string; orgId: string };
type Row = typeof requestAttachments.$inferSelect;

const keyOf = (row: Row) => attachmentKey({ orgId: row.orgId, requestId: row.requestId, id: row.id, contentType: row.contentType as AttachmentType });
const mine = (request: Owner) => and(eq(requestAttachments.requestId, request.id), eq(requestAttachments.orgId, request.orgId));

/** The images of a request that really are in the storage, oldest first. */
export async function storedAttachments(db: DbOrTx, request: Owner): Promise<Row[]> {
  return db
    .select()
    .from(requestAttachments)
    .where(and(mine(request), eq(requestAttachments.status, "stored")))
    .orderBy(asc(requestAttachments.createdAt), asc(requestAttachments.id));
}

/** A link that accepts one image for this request. Nothing is shown until `confirmAttachment` has seen the file. */
export async function prepareAttachment(
  db: Db,
  storage: StorageProvider | null,
  request: Owner,
  userId: string,
  input: { name: string; contentType: string; size: number },
  now = new Date(),
): Promise<{ id: string; upload: UploadTicket }> {
  if (!storage) throw new AppError("notConfigured");
  if (!isAttachmentType(input.contentType) || input.size <= 0 || input.size > ATTACHMENT_LIMITS.bytes) throw new AppError("invalid");
  // Uploads that never arrived no longer count.
  await db.delete(requestAttachments).where(and(mine(request), eq(requestAttachments.status, "pending"), lt(requestAttachments.createdAt, new Date(now.getTime() - ATTACHMENT_PENDING_MS))));
  const existing = await db.select({ id: requestAttachments.id }).from(requestAttachments).where(mine(request));
  if (existing.length >= ATTACHMENT_LIMITS.count) throw new AppError("conflict");
  const [row] = await db
    .insert(requestAttachments)
    .values({ orgId: request.orgId, requestId: request.id, name: cleanFileName(input.name), contentType: input.contentType, size: input.size, createdBy: userId, createdAt: now })
    .returning();
  if (!row) throw new AppError("notFound");
  const upload = await storage.signUpload({
    key: keyOf(row),
    contentType: input.contentType,
    maxBytes: ATTACHMENT_LIMITS.bytes,
    expiresAt: new Date(now.getTime() + 10 * 60_000),
    retentionDays: ATTACHMENT_RETENTION_DAYS,
  });
  return { id: row.id, upload };
}

async function find(db: DbOrTx, request: Owner, id: string): Promise<Row> {
  const [row] = await db.select().from(requestAttachments).where(and(mine(request), eq(requestAttachments.id, id))).limit(1);
  if (!row) throw new AppError("notFound");
  return row;
}

/** The browser says the upload is done: look in the storage, and keep the image only if it is there and small enough. */
export async function confirmAttachment(db: Db, storage: StorageProvider | null, request: Owner, id: string): Promise<{ name: string }> {
  if (!storage) throw new AppError("notConfigured");
  const row = await find(db, request, id);
  if (row.status === "stored") return { name: row.name };
  const found = await storage.head(keyOf(row));
  if (!found || found.size <= 0 || found.size > ATTACHMENT_LIMITS.bytes) {
    await db.delete(requestAttachments).where(eq(requestAttachments.id, row.id));
    if (found) await storage.remove([keyOf(row)]);
    throw new AppError("invalid");
  }
  await db.update(requestAttachments).set({ status: "stored", size: found.size }).where(eq(requestAttachments.id, row.id));
  return { name: row.name };
}

export async function removeAttachment(db: Db, storage: StorageProvider | null, request: Owner, id: string): Promise<{ name: string }> {
  const row = await find(db, request, id);
  await db.delete(requestAttachments).where(eq(requestAttachments.id, row.id));
  if (storage) await storage.remove([keyOf(row)]);
  return { name: row.name };
}

export type AttachmentLink = { id: string; name: string; url: string };

/** Short-lived links to look at the images. The caller has checked that the person may see the request. */
export async function attachmentLinks(db: DbOrTx, storage: StorageProvider | null, request: Owner, now = new Date()): Promise<AttachmentLink[]> {
  if (!storage) return [];
  const rows = await storedAttachments(db, request);
  if (rows.length === 0) return [];
  const links = await storage.signReads(rows.map(keyOf), new Date(now.getTime() + 15 * 60_000));
  return rows.flatMap((row) => {
    const url = links.get(keyOf(row));
    return url ? [{ id: row.id, name: row.name, url }] : [];
  });
}

/** What the coding agent's job downloads next to its task: our own file names, and links that work for a few minutes. */
export async function attachmentsForBuild(db: DbOrTx, storage: StorageProvider | null, request: Owner, now = new Date()): Promise<{ file: string; url: string }[]> {
  if (!storage) return [];
  const rows = (await storedAttachments(db, request)).slice(0, ATTACHMENT_LIMITS.count);
  if (rows.length === 0) return [];
  const links = await storage.signReads(rows.map(keyOf), new Date(now.getTime() + 10 * 60_000));
  return rows.flatMap((row, position) => {
    const url = links.get(keyOf(row));
    return url ? [{ file: attachmentFile(position, row.contentType as AttachmentType), url }] : [];
  });
}
