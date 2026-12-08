import { z } from "zod";
import { REJECT_REASONS } from "@/features/deck/types";
import { SPEC_LIMITS } from "@/features/requests/spec";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { decideCard } from "@/server/services/cards";
import { requestDeps } from "@/server/services/request-deps";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

const body = z.strictObject({
  /** Made by the deck on the device: the same id twice is one decision. */
  id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  action: z.enum(["merge", "reject", "changes"]),
  /** Which round of the request the card showed: a decision never lands on newer code than the one that was looked at. */
  round: z.number().int().min(0).max(10_000),
  reason: z.enum(REJECT_REASONS).optional(),
  note: z.string().max(SPEC_LIMITS.feedback).optional(),
});

/**
 * A Validator's decision on a card: merge, reject or request changes. The
 * role, the merge rules and "once only" are all decided by the service; the
 * deck's own checks are a courtesy.
 */
export const POST = route<z.infer<typeof body>, Params>({ body }, async ({ db, viewer, params, body }) => {
  const scope = await requireScope(db, viewer, params.slug);
  if (!z.uuid().safeParse(params.id).success) throw new AppError("notFound");
  return decideCard(db, requestDeps(), scope, params.id, body);
});
