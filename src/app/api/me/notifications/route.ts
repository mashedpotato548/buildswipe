import { z } from "zod";
import { route } from "@/server/http";
import { saveNotificationPrefs } from "@/server/services/push";

const minute = z.int().min(0).max(1439).nullable();

export const PUT = route(
  {
    body: z.strictObject({
      push: z.boolean(),
      quietStart: minute,
      quietEnd: minute,
      timeZone: z.string().max(64),
    }),
  },
  async ({ db, viewer, body }) => {
    await saveNotificationPrefs(db, viewer, body);
  },
);
