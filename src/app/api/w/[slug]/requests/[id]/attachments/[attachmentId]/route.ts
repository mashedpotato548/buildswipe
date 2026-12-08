import { z } from "zod";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { requestDeps } from "@/server/services/request-deps";
import { confirmRequestImage, removeRequestImage } from "@/server/services/requests";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string; attachmentId: string };

function ids(params: Params): { id: string; attachmentId: string } {
  if (!z.uuid().safeParse(params.id).success || !z.uuid().safeParse(params.attachmentId).success) throw new AppError("notFound");
  return { id: params.id, attachmentId: params.attachmentId };
}

/** The browser finished its upload: the image is kept once we have seen it in the storage. */
export const POST = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  const { id, attachmentId } = ids(params);
  return { request: await confirmRequestImage(db, requestDeps(), scope, id, attachmentId) };
});

/** Removes an image, while the sheet is not confirmed. */
export const DELETE = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  const { id, attachmentId } = ids(params);
  return { request: await removeRequestImage(db, requestDeps(), scope, id, attachmentId) };
});
