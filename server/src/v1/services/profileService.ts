import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { invalidateAccountState } from '../../auth/services/accountService';
import { db, Executor } from '../../db/client';
import { profiles } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { PRIVACY_VERSION } from '../../lib/privacyPolicy';
import { TERMS_VERSION } from '../../lib/terms';
import { usernameCandidates, usernameKey, usernameProblem } from '../../lib/username';
import { GoalInput, setGoal } from './goalService';
import { updateSettings } from './settingsService';
import { logWeight } from './weightService';

const profileColumns = {
  id: profiles.id,
  firstName: profiles.firstName,
  lastName: profiles.lastName,
  username: profiles.username,
  dateOfBirth: profiles.dateOfBirth,
  sex: profiles.sex,
  heightCm: profiles.heightCm,
  activityLevel: profiles.activityLevel,
  dietPreference: profiles.dietPreference,
  unitSystem: profiles.unitSystem,
  timezone: profiles.timezone,
  avatarPath: profiles.avatarPath,
  onboardingCompletedAt: profiles.onboardingCompletedAt,
  onboardingAnswers: profiles.onboardingAnswers,
  allergies: profiles.allergies,
  healthConditions: profiles.healthConditions,
  createdAt: profiles.createdAt,
  updatedAt: profiles.updatedAt,
};

export type ProfileUpdate = Partial<
  Pick<
    typeof profiles.$inferInsert,
    | 'firstName'
    | 'lastName'
    | 'username'
    | 'dateOfBirth'
    | 'sex'
    | 'heightCm'
    | 'activityLevel'
    | 'dietPreference'
    | 'unitSystem'
    | 'timezone'
    | 'avatarPath'
    | 'onboardingAnswers'
    | 'allergies'
    | 'healthConditions'
  >
> & {
  /** A whole name in one piece, from the control panel or an older app: split into first and last. */
  fullName?: string | null;
};

/** "Asha Rao" is first name "Asha", last name "Rao"; everything after the first word is the last name. */
export function splitName(fullName: string | null | undefined): { firstName: string | null; lastName: string | null } {
  const [first, ...rest] = (fullName ?? '').trim().split(/\s+/);
  return { firstName: first || null, lastName: rest.join(' ') || null };
}

export interface OnboardingInput
  extends Required<Omit<ProfileUpdate, 'avatarPath' | 'onboardingAnswers' | 'username' | 'fullName' | 'firstName' | 'lastName' | 'allergies' | 'healthConditions'>>,
    Pick<ProfileUpdate, 'allergies' | 'healthConditions'> {
  /** Asked for by the app; older app versions do not send one. */
  username?: string;
  /** Not asked at onboarding any more; older app versions still send it. */
  fullName?: string;
  weightKg: number;
  goal: GoalInput;
  answers?: Record<string, unknown>;
  waterGoalMl?: number;
  /** The user ticked "I agree" to the terms and the privacy policy. Required from the app's own
   *  onboarding; left out when a dietitian answers for a client, who has not agreed to anything yet. */
  acceptedTerms?: true;
}

export async function getProfile(userId: string, ex: Executor = db) {
  const [profile] = await ex.select(profileColumns).from(profiles).where(eq(profiles.id, userId)).limit(1);
  if (!profile) throw new AppError(404, 'NOT_FOUND', 'Profile not found');
  return profile;
}

/** True when the database turned a write away because the value must be unique and is not. */
export const isTaken = (err: unknown) =>
  (err as { code?: string }).code === '23505' || (err as { cause?: { code?: string } }).cause?.code === '23505';

export async function updateProfile(userId: string, update: ProfileUpdate, ex: Executor = db) {
  if (Object.keys(update).length === 0) return getProfile(userId, ex);
  const { fullName, ...rest } = update;
  const values = fullName !== undefined ? { ...splitName(fullName), ...rest } : rest;
  try {
    const [profile] = await ex.update(profiles).set(values).where(eq(profiles.id, userId)).returning(profileColumns);
    if (!profile) throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    // The timezone is kept with the account state: a new one is read afresh.
    if (rest.timezone !== undefined) invalidateAccountState(userId);
    return profile;
  } catch (err) {
    // The index is the last word on who has a name: two people asking at once cannot both get it.
    if (update.username && isTaken(err)) throw new AppError(409, 'USERNAME_TAKEN', 'That username is taken. Try another');
    throw err;
  }
}

const MAX_SUGGESTIONS = 4;

/**
 * Whether a username can be used by this user, and names close to it that are free.
 * Suggestions come with a name that is taken or cannot be used; a free one needs none.
 */
export async function checkUsername(userId: string, typed: string) {
  const username = typed.trim();
  const reason = usernameProblem(username);
  const [me] = await db.select({ firstName: profiles.firstName, lastName: profiles.lastName }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  const candidates = usernameCandidates(username, [me?.firstName, me?.lastName].filter(Boolean).join(' '));
  // One trip to the database for the name itself and every candidate.
  const taken = new Set(
    (
      await db
        .select({ key: sql<string>`lower(${profiles.username})` })
        .from(profiles)
        .where(and(inArray(sql`lower(${profiles.username})`, [username, ...candidates].map(usernameKey)), ne(profiles.id, userId)))
    ).map(row => row.key),
  );
  const available = reason === null && !taken.has(usernameKey(username));
  return {
    username,
    valid: reason === null,
    available,
    reason: reason ?? (available ? null : 'That username is taken'),
    suggestions: available ? [] : candidates.filter(c => !taken.has(usernameKey(c))).slice(0, MAX_SUGGESTIONS),
  };
}

/**
 * Saves the profile, the first weight and the first goal in one transaction.
 * Safe to call again: the same day's weight and goal are replaced, not duplicated.
 */
export async function completeOnboarding(userId: string, input: OnboardingInput) {
  const { weightKg, goal: goalInput, answers, waterGoalMl, acceptedTerms, ...details } = input;

  const result = await db.transaction(async tx => {
    await updateProfile(userId, answers ? { ...details, onboardingAnswers: answers } : details, tx);
    const settings = await updateSettings(userId, waterGoalMl ? { waterGoalMl } : {}, tx);
    await logWeight(userId, { weightKg }, tx);
    const goal = await setGoal(userId, goalInput, tx);

    const [profile] = await tx
      .update(profiles)
      .set({
        onboardingCompletedAt: new Date(),
        // The versions are this server's own, so they are the texts the app was shown.
        ...(acceptedTerms ? { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION } : {}),
      })
      .where(eq(profiles.id, userId))
      .returning(profileColumns);

    return { profile, goal, settings };
  });

  invalidateAccountState(userId);
  return result;
}
