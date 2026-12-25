import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { dietitianClients, dietitianReferralCodes, dietitianReferrals, dietitians, profiles, users } from '../../db/schema';
import { env } from '../../lib/env';
import { AppError } from '../../lib/errors';
import { joinUrl, newCode, normalizeCode, type ReferralSource } from '../../lib/referral';
import { assertDietitian, dietitianMe, isDietitian } from './dietitianService';
import { isTaken } from './profileService';
import { toPerson } from './shareService';

// Dietitian referral codes: the other way into a dietitian's care. The dietitian hands out
// her code (or its link); the client enters it, is shown who she is and what she will see,
// and agrees. That agreement is the client's, so the link is active at once, as with the
// emailed code in dietitianService.ts. Each use is also written to dietitian_referrals, which
// outlives the link, so it is known later who came in through whose code.

const MAX_TRIES = 5;

const notFound = () => new AppError(404, 'CODE_NOT_FOUND', 'That code does not match a dietitian. Check it and try again');
const retired = () => new AppError(404, 'CODE_RETIRED', 'That code no longer works. Ask your dietitian for their new one');

const shareable = (code: string) => ({ code, url: joinUrl(env.JOIN_BASE_URL ?? env.PUBLIC_URL, code) });

/** The name a code starts with: the dietitian's first name, else the name on the dietitians list, else her username. */
async function nameFor(dietitianId: string) {
  const [row] = await db
    .select({ firstName: profiles.firstName, listed: dietitians.name, username: profiles.username })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.id))
    .leftJoin(dietitians, eq(dietitians.email, sql`lower(${users.email})`))
    .where(eq(profiles.id, dietitianId))
    .limit(1);
  return row?.firstName || row?.listed || row?.username || null;
}

/** Makes a new active code. A clash with an existing code (very unlikely) is tried again with new letters. */
async function createCode(dietitianId: string, retireOld: boolean) {
  const name = await nameFor(dietitianId);
  for (let i = 0; i < MAX_TRIES; i++) {
    const code = newCode(name);
    try {
      await db.transaction(async tx => {
        if (retireOld) {
          await tx
            .update(dietitianReferralCodes)
            .set({ active: false, retiredAt: new Date() })
            .where(and(eq(dietitianReferralCodes.dietitianId, dietitianId), eq(dietitianReferralCodes.active, true)));
        }
        await tx.insert(dietitianReferralCodes).values({ code, dietitianId });
      });
      return code;
    } catch (err) {
      if (!isTaken(err)) throw err;
      // Either the code is someone else's, or two requests made her first code at once: use the one that won.
      if (!retireOld) {
        const existing = await activeCode(dietitianId);
        if (existing) return existing;
      }
    }
  }
  throw new AppError(503, 'CODE_UNAVAILABLE', 'Could not make a code just now. Try again');
}

async function activeCode(dietitianId: string) {
  const [row] = await db
    .select({ code: dietitianReferralCodes.code })
    .from(dietitianReferralCodes)
    .where(and(eq(dietitianReferralCodes.dietitianId, dietitianId), eq(dietitianReferralCodes.active, true)))
    .limit(1);
  return row?.code ?? null;
}

/** The dietitian's code and its link, made the first time she asks. */
export async function myCode(dietitianId: string) {
  await assertDietitian(dietitianId);
  return shareable((await activeCode(dietitianId)) ?? (await createCode(dietitianId, false)));
}

/** A new code for the dietitian; the old one stops working at once. */
export async function rotateCode(dietitianId: string) {
  await assertDietitian(dietitianId);
  return shareable(await createCode(dietitianId, true));
}

/** The dietitian a code belongs to, if the code still works and she is still a dietitian with an active account. */
async function resolve(userId: string, input: string) {
  const code = normalizeCode(input);
  if (!code) throw notFound();
  const [row] = await db
    .select({
      code: dietitianReferralCodes.code,
      active: dietitianReferralCodes.active,
      id: profiles.id,
      username: profiles.username,
      firstName: profiles.firstName,
      status: profiles.status,
    })
    .from(dietitianReferralCodes)
    .innerJoin(profiles, eq(profiles.id, dietitianReferralCodes.dietitianId))
    .where(eq(dietitianReferralCodes.code, code))
    .limit(1);
  if (!row) throw notFound();
  if (!row.active) throw retired();
  if (row.status !== 'active' || !(await isDietitian(row.id))) throw notFound();
  if (row.id === userId) throw new AppError(400, 'OWN_CODE', 'This is your own code. Share it with your clients');
  return { code: row.code, dietitian: toPerson(row) };
}

async function isLinked(dietitianId: string, clientId: string) {
  const [row] = await db
    .select({ status: dietitianClients.status })
    .from(dietitianClients)
    .where(and(eq(dietitianClients.dietitianId, dietitianId), eq(dietitianClients.clientId, clientId), eq(dietitianClients.status, 'active')))
    .limit(1);
  return !!row;
}

/** Who a code belongs to, for the client to see before agreeing. Nothing is changed. */
export async function lookupCode(userId: string, input: string) {
  const { code, dietitian } = await resolve(userId, input);
  return { code, dietitian, alreadyLinked: await isLinked(dietitian.id, userId) };
}

/** The client agrees: they become the dietitian's client now. Using the code again while linked changes nothing. */
export async function redeemCode(userId: string, input: string, source: ReferralSource) {
  const { code, dietitian } = await resolve(userId, input);
  if (await isLinked(dietitian.id, userId)) return { dietitian, alreadyLinked: true, me: await dietitianMe(userId) };

  const now = new Date();
  await db.transaction(async tx => {
    await tx
      .insert(dietitianClients)
      .values({ dietitianId: dietitian.id, clientId: userId, status: 'active', acceptedAt: now })
      .onConflictDoUpdate({ target: [dietitianClients.dietitianId, dietitianClients.clientId], set: { status: 'active', acceptedAt: now } });
    await tx.insert(dietitianReferrals).values({ dietitianId: dietitian.id, clientId: userId, code, source });
  });
  return { dietitian, alreadyLinked: false, me: await dietitianMe(userId) };
}
