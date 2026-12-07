import { getPushTransport } from "@/server/push-transport";
import { route } from "@/server/http";
import { consumeRate, RATE_RULES } from "@/server/rate-limit";
import { notifyUser } from "@/server/services/notify";

/** Sends the signed-in person a sample notification, to check their device. */
export const POST = route({}, async ({ db, viewer }) => {
  await consumeRate(db, `testNotification:${viewer.id}`, RATE_RULES.testNotification);
  const result = await notifyUser(db, getPushTransport(), {
    userId: viewer.id,
    orgId: null,
    event: { kind: "test", nonce: crypto.randomUUID() },
  });
  return { sent: result.sent, heldBack: result.heldBack };
});
