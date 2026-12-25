// TODO(remove before launch): makes the two test accounts (see "TO DO.md").
//
//   devuser@test.com  an ordinary user
//   devdiet@test.com  a dietitian
//
// Both sign in with the fixed code in TEST_OTP_CODE (0000), which only works while both
// addresses are in TEST_OTP_EMAILS in the server's .env. Both have finished onboarding, so they
// land on their home page. They are not linked: connect them with devdiet's referral code, or
// from devdiet's "Add a client".
//
// Usage: npm run db:seed:test-users          (safe to run again: existing accounts are kept)
//        npm run db:seed:test-users -- remove (deletes both accounts and everything they own)

import { inArray } from 'drizzle-orm';
import { userForVerifiedEmail } from '../../auth/services/userService';
import { env } from '../../lib/env';
import { onboardingSchema } from '../../v1/routes/profileRoutes';
import { setDietitian } from '../../v1/services/dietitianService';
import { completeOnboarding, getProfile, isTaken } from '../../v1/services/profileService';
import { db, sqlClient } from '../client';
import { users } from '../schema';

const ACCOUNTS = [
  { email: 'devuser@test.com', username: 'devuser', fullName: 'Dev User', dietitian: false },
  { email: 'devdiet@test.com', username: 'devdiet', fullName: 'Dev Dietitian', dietitian: true },
];

const answers = {
  dateOfBirth: '1995-06-15',
  sex: 'female',
  heightCm: 165,
  weightKg: 68,
  activityLevel: 'moderate',
  dietPreference: 'vegetarian',
  unitSystem: 'metric',
  timezone: 'Asia/Kolkata',
  goal: { goalType: 'lose', weeklyPaceKg: 0.5 },
  waterGoalMl: 2500,
};

async function make(account: (typeof ACCOUNTS)[number]) {
  const { user, created } = await userForVerifiedEmail(account.email);
  const profile = await getProfile(user.id);
  if (!profile?.onboardingCompletedAt) {
    const input = onboardingSchema.parse({ ...answers, fullName: account.fullName, username: account.username });
    try {
      await completeOnboarding(user.id, input);
    } catch (err) {
      // Someone else has the username: the account keeps the one it was given.
      if (!isTaken(err)) throw err;
      await completeOnboarding(user.id, { ...input, username: undefined });
    }
  }
  if (account.dietitian) await setDietitian(account.email, true, account.fullName);
  console.log(`${account.email}  ${created ? 'made' : 'already there'}${account.dietitian ? '  (dietitian)' : ''}`);
}

async function main() {
  const emails = ACCOUNTS.map(a => a.email);
  if (process.argv[2] === 'remove') {
    for (const a of ACCOUNTS) if (a.dietitian) await setDietitian(a.email, false);
    // Everything a user owns goes with the user row.
    await db.delete(users).where(inArray(users.email, emails));
    console.log('Removed the test accounts.');
    return;
  }

  for (const account of ACCOUNTS) await make(account);
  const missing = emails.filter(e => !env.TEST_OTP_EMAILS.includes(e));
  if (!env.TEST_OTP_CODE || missing.length) {
    console.log(`\nSigning in with a fixed code is off. In server/.env set:\n  TEST_OTP_EMAILS=${emails.join(',')}\n  TEST_OTP_CODE=0000`);
  } else {
    console.log(`\nSign in with either email and the code ${env.TEST_OTP_CODE}.`);
  }
}

main()
  .catch(err => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
