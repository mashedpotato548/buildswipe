import { eq } from "drizzle-orm";
import { normalizeEmail } from "@/features/access/validate";
import { users } from "../db/schema";
import type { DbOrTx } from "../db/types";
import type { Viewer } from "../tenant";

/** Who the sign-in provider says is making this request. The e-mail is verified by the provider. */
export type Identity = { authId: string; email: string; name: string | null };

export async function findUserByAuthId(db: DbOrTx, authId: string): Promise<Viewer | null> {
  const [row] = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(eq(users.authId, authId))
    .limit(1);
  return row ?? null;
}

/** Creates the person's row at first sign-in and keeps the e-mail and name in step afterwards. */
export async function upsertUser(db: DbOrTx, identity: Identity): Promise<Viewer> {
  const email = normalizeEmail(identity.email);
  const name = identity.name?.trim().slice(0, 120) || null;
  const [row] = await db
    .insert(users)
    .values({ authId: identity.authId, email, name })
    .onConflictDoUpdate({ target: users.authId, set: { email, name } })
    .returning({ id: users.id, email: users.email, name: users.name });
  if (!row) throw new Error("User row could not be written.");
  return row;
}
