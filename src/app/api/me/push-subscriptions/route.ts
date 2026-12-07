import { z } from "zod";
import { route } from "@/server/http";
import { deletePushSubscription, savePushSubscription } from "@/server/services/push";

const endpoint = z.string().max(1024);

export const POST = route(
  {
    body: z.object({
      endpoint,
      // Browsers add fields such as `expirationTime`; only these are kept.
      keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
    }),
  },
  async ({ db, viewer, body, request }) => {
    await savePushSubscription(
      db,
      viewer,
      { endpoint: body.endpoint, keys: { p256dh: body.keys.p256dh, auth: body.keys.auth } },
      request.headers.get("user-agent"),
    );
  },
);

export const DELETE = route({ body: z.strictObject({ endpoint }) }, async ({ db, viewer, body }) => {
  await deletePushSubscription(db, viewer, body.endpoint);
});
