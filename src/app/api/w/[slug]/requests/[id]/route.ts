import { z } from "zod";
import { SPEC_LIMITS } from "@/features/requests/spec";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { requestDeps } from "@/server/services/request-deps";
import { answerQuestions, askChange, askFix, confirmRequest, getRequest, rerunQa, restartPreview, retryRequest, saveSpec, sendToValidator, startChanges } from "@/server/services/requests";
import { requireScope } from "@/server/tenant";

type Params = { slug: string; id: string };

function requestId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new AppError("notFound");
  return id;
}

/** One request. Asked every 5 seconds while an agent or a sandbox is at work: each look moves it forward. */
export const GET = route<Record<string, never>, Params>({}, async ({ db, viewer, params }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return { request: await getRequest(db, requestDeps(), scope, requestId(params.id)) };
});

const specBody = z.strictObject({ spec: z.record(z.string(), z.unknown()) });

/** The Requester corrects the sheet by hand. Its exact shape is checked by the service. */
export const PUT = route<z.infer<typeof specBody>, Params>({ body: specBody }, async ({ db, viewer, params, body }) => {
  const scope = await requireScope(db, viewer, params.slug);
  return { request: await saveSpec(db, requestDeps(), scope, requestId(params.id), body.spec) };
});

const actionBody = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("answers"), answers: z.array(z.strictObject({ question: z.string().max(2_000), answer: z.string().max(4_000) })).max(SPEC_LIMITS.questions) }),
  z.strictObject({ action: z.literal("confirm") }),
  z.strictObject({ action: z.literal("change"), text: z.string().min(3).max(SPEC_LIMITS.feedback) }),
  z.strictObject({ action: z.literal("retry") }),
  z.strictObject({ action: z.literal("send") }),
  z.strictObject({ action: z.literal("restartPreview") }),
  z.strictObject({ action: z.literal("fix") }),
  z.strictObject({ action: z.literal("rerunQa") }),
  z.strictObject({ action: z.literal("startChanges") }),
]);

/** What a person does with a request. Who may do what, and when, is decided by the service and the state machine. */
export const POST = route<z.infer<typeof actionBody>, Params>({ body: actionBody }, async ({ db, viewer, params, body }) => {
  const scope = await requireScope(db, viewer, params.slug);
  const id = requestId(params.id);
  const deps = requestDeps();
  switch (body.action) {
    case "answers":
      return { request: await answerQuestions(db, deps, scope, id, body.answers) };
    case "confirm":
      return { request: await confirmRequest(db, deps, scope, id) };
    case "change":
      return { request: await askChange(db, deps, scope, id, { text: body.text }) };
    case "retry":
      return { request: await retryRequest(db, deps, scope, id) };
    case "send":
      return { request: await sendToValidator(db, deps, scope, id) };
    case "restartPreview":
      return { request: await restartPreview(db, deps, scope, id) };
    case "fix":
      return { request: await askFix(db, deps, scope, id) };
    case "rerunQa":
      return { request: await rerunQa(db, deps, scope, id) };
    case "startChanges":
      return { request: await startChanges(db, deps, scope, id) };
  }
});
