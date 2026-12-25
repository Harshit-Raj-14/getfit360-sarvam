import { eq, SQL, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { dietitians, profiles, users } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { AccountState, canReactivate } from '../../lib/userStatus';
import type { AuthUser } from './jwtService';
import { splitName } from '../../v1/services/profileService';

export type User = typeof users.$inferSelect;

export interface FoundUser {
  user: User;
  /** True when this sign-in created the account. */
  created: boolean;
}

async function findOne(where: SQL): Promise<User | undefined> {
  const [user] = await db.select().from(users).where(where).limit(1);
  return user;
}

/** Creates the user and their profile row together. Null if someone else just took the email / phone. */
async function create(values: typeof users.$inferInsert, fullName?: string | null): Promise<User | null> {
  return db.transaction(async tx => {
    const [user] = await tx.insert(users).values(values).onConflictDoNothing().returning();
    if (!user) return null;
    // A name Google or Apple gave is kept as first and last name.
    await tx.insert(profiles).values({ id: user.id, ...splitName(fullName) });
    return user;
  });
}

async function findOrCreate(where: SQL, values: typeof users.$inferInsert, fullName?: string | null): Promise<FoundUser> {
  const existing = await findOne(where);
  if (existing) return { user: existing, created: false };

  const created = await create(values, fullName);
  if (created) return { user: created, created: true };

  // Two sign-ins for the same new email / phone at once: the other one created it.
  const raced = await findOne(where);
  if (!raced) throw new AppError(409, 'CONFLICT', 'Could not create the account. Try again');
  return { user: raced, created: false };
}

/** The user who proved they own this email address with a code. Created on first use. */
export async function userForVerifiedEmail(email: string): Promise<FoundUser> {
  const found = await findOrCreate(eq(users.email, email), { email, emailVerifiedAt: new Date() });
  if (!found.user.emailVerifiedAt) {
    [found.user] = await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, found.user.id)).returning();
  }
  return found;
}

/** The user who proved they own this phone number with a code. Created on first use. */
export async function userForVerifiedPhone(phone: string): Promise<FoundUser> {
  const found = await findOrCreate(eq(users.phone, phone), { phone, phoneVerifiedAt: new Date() });
  if (!found.user.phoneVerifiedAt) {
    [found.user] = await db.update(users).set({ phoneVerifiedAt: new Date() }).where(eq(users.id, found.user.id)).returning();
  }
  return found;
}

/** What Google or Apple vouch for about the person signing in. */
export interface ProviderIdentity {
  /** The provider's permanent id for the account. */
  sub: string;
  /** Verified by the provider, lower case. Apple may not give one. */
  email: string | null;
  name: string | null;
}

// Where each provider's id is kept on the user. A new provider is one line here plus its column.
const PROVIDERS = {
  google: { column: users.googleSub, key: 'googleSub', label: 'Google' },
  apple: { column: users.appleSub, key: 'appleSub', label: 'Apple' },
} as const;

export type Provider = keyof typeof PROVIDERS;

/**
 * The user behind a Google or Apple account. An account whose verified email already has
 * an account here (made with an email code, or with the other provider) is the same
 * person: the provider is attached to that account.
 */
export async function userForProvider(provider: Provider, identity: ProviderIdentity): Promise<FoundUser> {
  const { column, key, label } = PROVIDERS[provider];

  const linked = await findOne(eq(column, identity.sub));
  if (linked) return { user: linked, created: false };

  // No email to match on: the account is known by the provider's id alone.
  if (!identity.email) {
    return findOrCreate(eq(column, identity.sub), { [key]: identity.sub }, identity.name);
  }

  const found = await findOrCreate(
    eq(users.email, identity.email),
    { email: identity.email, [key]: identity.sub, emailVerifiedAt: new Date() },
    identity.name,
  );
  if (found.user[key] === identity.sub) return found;

  if (found.user[key]) {
    // The email belongs to an account already tied to a different account at this provider.
    throw new AppError(409, 'ACCOUNT_CONFLICT', `This email is linked to a different ${label} account`);
  }
  const [user] = await db
    .update(users)
    .set({ [key]: identity.sub, emailVerifiedAt: found.user.emailVerifiedAt ?? new Date() })
    .where(eq(users.id, found.user.id))
    .returning();
  return { user, created: found.created };
}

/** What the app shows of the signed-in user: how they sign in and their profile, in one read. */
export async function getMe(id: string) {
  const [me] = await db
    .select({
      email: users.email,
      phone: users.phone,
      // On the dietitians list: the account may use dietitian mode.
      isDietitian: sql<boolean>`exists (select 1 from ${dietitians} where ${dietitians.email} = lower(${users.email}))`,
      profile: {
        username: profiles.username,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        dateOfBirth: profiles.dateOfBirth,
        sex: profiles.sex,
        heightCm: profiles.heightCm,
        activityLevel: profiles.activityLevel,
        dietPreference: profiles.dietPreference,
        allergies: profiles.allergies,
        healthConditions: profiles.healthConditions,
        unitSystem: profiles.unitSystem,
        timezone: profiles.timezone,
        avatarPath: profiles.avatarPath,
        onboardingCompletedAt: profiles.onboardingCompletedAt,
        createdAt: profiles.createdAt,
      },
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.id, users.id))
    .where(eq(users.id, id))
    .limit(1);
  return me;
}

/** The signed-in user as the app gets them: GET /auth/me, and part of GET /home. */
export async function meOf(user: AuthUser, accountState: AccountState) {
  const account = await getMe(user.id);
  return {
    user: {
      id: user.id,
      // Read fresh: an email or phone added since the token was issued shows at once.
      email: account?.email ?? user.email,
      phone: account?.phone ?? user.phone,
      status: accountState.status,
      canReactivate: canReactivate(accountState),
      onboardingCompleted: accountState.onboardingCompleted,
      isDietitian: account?.isDietitian ?? false,
    },
    profile: account?.profile ?? null,
  };
}

export async function getUser(id: string): Promise<User | undefined> {
  return findOne(eq(users.id, id));
}
