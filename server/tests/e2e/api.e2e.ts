// End-to-end suite: drives the real API against the database in .env (the QA project),
// with a fake AI provider. It creates throwaway users and deletes them afterwards.
// Run with: npm run test:e2e

import request from 'supertest';
import { inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import app from '../../index';
import { NO_META } from '../../src/auth/services/authEvents';
import { createSession } from '../../src/auth/services/sessionService';
import { userForVerifiedEmail } from '../../src/auth/services/userService';
import { supabaseAdmin } from '../../src/lib/supabase';
import { db, sqlClient } from '../../src/db/client';
import { otpCodes, users } from '../../src/db/schema';
import { logger } from '../../src/lib/logger';
import { setDietitian } from '../../src/v1/services/dietitianService';
import { compactOldWater } from '../../src/v1/services/waterService';

// AI calls get fixed answers, so the run needs no key and calls no real provider.
vi.mock('../../src/ai/registry', async () => {
  const fake = (await import('../fixtures/fakeAiProvider')).createFakeAiProvider();
  return {
    enabledProviders: async () => new Map([[fake.name, fake]]),
    providersFor: async () => [fake],
    knownProviderNames: () => [fake.name],
  };
});

const api = '/api/v1';

interface TestUser {
  id: string;
  auth: { Authorization: string };
}

async function makeUser(tag: string): Promise<TestUser> {
  const email = `e2e-${tag}-${Date.now()}@example.com`;
  const { user } = await userForVerifiedEmail(email);
  const session = await createSession(user, 'dev', NO_META);
  return { id: user.id, auth: { Authorization: `Bearer ${session.accessToken}` } };
}

const onboarding = {
  fullName: 'E2E User',
  dateOfBirth: '1996-05-10',
  sex: 'male',
  heightCm: 175,
  weightKg: 80,
  activityLevel: 'moderate',
  dietPreference: 'vegetarian',
  unitSystem: 'metric',
  timezone: 'Asia/Kolkata',
  goal: { goalType: 'lose', weeklyPaceKg: 0.5 },
  answers: { habits: ['late dinner'] },
  waterGoalMl: 3000,
  acceptedTerms: true,
};

const roti = { name: 'Roti', quantity: 2, unit: 'piece', caloriesKcal: 220, proteinG: 7, carbsG: 40, fatG: 3 };
const dal = { name: 'Dal', quantity: 1, unit: 'bowl', caloriesKcal: 180, proteinG: 9, carbsG: 24, fatG: 5 };

let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  [a, b] = await Promise.all([makeUser('a'), makeUser('b')]);
});

afterAll(async () => {
  // Everything a user owns goes with the user row.
  await db.delete(users).where(inArray(users.id, [a, b].filter(Boolean).map(u => u.id)));
  await db.delete(users).where(like(users.email, 'e2e-otp-%@example.com'));
  await db.delete(otpCodes).where(like(otpCodes.target, 'e2e-otp-%@example.com'));
  await sqlClient.end();
});

describe('auth', () => {
  it('returns the signed-in user', async () => {
    const res = await request(app).get(`${api}/auth/me`).set(a.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ id: a.id, status: 'active', onboardingCompleted: false });
  });

  it('lists sign-in methods without a token', async () => {
    const res = await request(app).get(`${api}/auth/methods`);
    expect(res.body.data.methods.length).toBeGreaterThan(0);
  });
});

describe('signing in with a code', () => {
  const email = `e2e-otp-${Date.now()}@example.com`;
  const target = { channel: 'email', email };
  // With no email sender set up, the code is written to the log; that is where the test reads it.
  const logged = vi.spyOn(logger, 'warn');
  let code = '';
  const lastCode = () => code;
  let session: { accessToken: string; refreshToken: string };

  it('sends a code without saying whether the account exists', async () => {
    const res = await request(app).post(`${api}/auth/otp/send`).send(target);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ sent: true, channel: 'email', resendAfterSec: 30 });
    code = (logged.mock.calls.at(-1)?.[0] as unknown as { code: string }).code;
    expect(code).toMatch(/^\d{4}$/);
  });

  it('makes the user wait before asking for another code', async () => {
    const res = await request(app).post(`${api}/auth/otp/send`).send(target);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('OTP_COOLDOWN');
    expect(res.body.error.details.retryAfterSec).toBeGreaterThan(0);
  });

  it('rejects a wrong code and counts the attempt', async () => {
    const wrong = lastCode() === '0000' ? '0001' : '0000';
    const res = await request(app).post(`${api}/auth/otp/verify`).send({ ...target, token: wrong });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: 'INVALID_OTP', details: { attemptsLeft: 4 } });
  });

  it('creates the account and a session on the right code', async () => {
    const res = await request(app)
      .post(`${api}/auth/otp/verify`)
      .send({ ...target, token: lastCode(), device: { platform: 'android', model: 'Pixel 9', appVersion: '1.0.0' } });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email, status: 'active', onboardingCompleted: false });
    session = res.body.data;

    const me = await request(app).get(`${api}/auth/me`).set('Authorization', `Bearer ${session.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(email);
  });

  it('does not accept the same code twice', async () => {
    const res = await request(app).post(`${api}/auth/otp/verify`).send({ ...target, token: lastCode() });
    expect(res.status).toBe(401);
  });

  it('rotates the refresh token, and still accepts the one before it', async () => {
    const first = await request(app).post(`${api}/auth/refresh`).send({ refreshToken: session.refreshToken });
    expect(first.status).toBe(200);
    expect(first.body.data.refreshToken).not.toBe(session.refreshToken);

    // As if the answer above never reached the phone: the old token is asked with again.
    const retry = await request(app).post(`${api}/auth/refresh`).send({ refreshToken: session.refreshToken });
    expect(retry.status).toBe(200);

    // The token from the lost answer was replaced and is now dead.
    const stale = await request(app).post(`${api}/auth/refresh`).send({ refreshToken: first.body.data.refreshToken });
    expect(stale.status).toBe(401);
    expect(stale.body.error.code).toBe('INVALID_REFRESH_TOKEN');

    session = retry.body.data;
  });

  it('rejects a refresh token it never issued', async () => {
    const res = await request(app).post(`${api}/auth/refresh`).send({ refreshToken: 'not-a-real-token' });
    expect(res.status).toBe(401);
  });

  it('ends the session on logout', async () => {
    const out = await request(app).post(`${api}/auth/logout`).set('Authorization', `Bearer ${session.accessToken}`);
    expect(out.status).toBe(200);
    const res = await request(app).post(`${api}/auth/refresh`).send({ refreshToken: session.refreshToken });
    expect(res.status).toBe(401);
  });

  it('rejects a Google token that Google did not sign', async () => {
    const res = await request(app).post(`${api}/auth/google`).send({ idToken: 'not.a.token' });
    expect([401, 403]).toContain(res.status);
  });
});

describe('adding a phone number to an account', () => {
  const phone = `+9199${String(Date.now()).slice(-8)}`;
  const target = { channel: 'phone', phone };
  const logged = vi.spyOn(logger, 'warn');
  let code = '';

  it('needs a signed-in user', async () => {
    const res = await request(app).post(`${api}/auth/identity/otp/send`).send(target);
    expect(res.status).toBe(401);
  });

  it('sends a code to the new number', async () => {
    const res = await request(app).post(`${api}/auth/identity/otp/send`).set(a.auth).send(target);
    expect(res.status).toBe(200);
    code = (logged.mock.calls.at(-1)?.[0] as unknown as { code: string }).code;
    expect(code).toMatch(/^\d{4}$/);
  });

  it('does not let that code sign anyone in', async () => {
    const res = await request(app).post(`${api}/auth/otp/verify`).send({ ...target, token: code });
    expect(res.status).toBe(401);
  });

  it('does not let another user use that code', async () => {
    const res = await request(app).post(`${api}/auth/identity/otp/verify`).set(b.auth).send({ ...target, token: code });
    expect(res.status).toBe(401);
  });

  it('adds the number once the code is right', async () => {
    const res = await request(app).post(`${api}/auth/identity/otp/verify`).set(a.auth).send({ ...target, token: code });
    expect(res.status).toBe(200);
    const me = await request(app).get(`${api}/auth/me`).set(a.auth);
    expect(me.body.data.user.phone).toBe(phone);
    expect(me.body.data.user.email).toMatch(/^e2e-a-/);

    // The owner is told, at the address the account already had.
    const notice = logged.mock.calls.at(-1)?.[0] as unknown as { to: string; notice: string };
    expect(notice.to).toMatch(/^e2e-a-/);
    expect(notice.notice).toContain('phone number added');
  });

  it('refuses a number that belongs to another account', async () => {
    const res = await request(app).post(`${api}/auth/identity/otp/send`).set(b.auth).send(target);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IDENTITY_TAKEN');
  });

  it('lets the owner sign in with the new number', async () => {
    await sqlClient`update otp_codes set created_at = created_at - interval '2 minutes' where target = ${phone}`;
    const sent = await request(app).post(`${api}/auth/otp/send`).send(target);
    expect(sent.status).toBe(200);
    const loginCode = (logged.mock.calls.at(-1)?.[0] as unknown as { code: string }).code;
    const res = await request(app).post(`${api}/auth/otp/verify`).send({ ...target, token: loginCode });
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(a.id);
    secondDevice = { Authorization: `Bearer ${res.body.data.accessToken}` };
    secondRefreshToken = res.body.data.refreshToken;
  });
});

// User a is now signed in twice: the session from setup, and the phone sign-in above.
let secondDevice: { Authorization: string };
let secondRefreshToken: string;

describe('devices', () => {
  it('lists where the account is signed in, this device first', async () => {
    const res = await request(app).get(`${api}/auth/sessions`).set(a.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0]).toMatchObject({ current: true, method: 'dev' });
    expect(res.body.data[1]).toMatchObject({ current: false, method: 'phone' });
  });

  it("does not show or end another user's sessions", async () => {
    const mine = await request(app).get(`${api}/auth/sessions`).set(a.auth);
    const res = await request(app).delete(`${api}/auth/sessions/${mine.body.data[1].id}`).set(b.auth);
    expect(res.status).toBe(404);
  });

  it('signs the other devices out, and they stop working at once', async () => {
    expect((await request(app).get(`${api}/auth/me`).set(secondDevice)).status).toBe(200);

    const res = await request(app).post(`${api}/auth/sessions/revoke-others`).set(a.auth);
    expect(res.body.data.signedOut).toBe(1);

    // The other device's access token has minutes left, but its session is over.
    const after = await request(app).get(`${api}/auth/me`).set(secondDevice);
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe('SESSION_ENDED');
    const refresh = await request(app).post(`${api}/auth/refresh`).send({ refreshToken: secondRefreshToken });
    expect(refresh.status).toBe(401);

    // This device is untouched.
    expect((await request(app).get(`${api}/auth/me`).set(a.auth)).status).toBe(200);
  });

  it('rejects an Apple token that Apple did not sign', async () => {
    const res = await request(app).post(`${api}/auth/apple`).send({ identityToken: 'not.a.token' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('APPLE_TOKEN_INVALID');
  });
});

describe('onboarding and goals', () => {
  it('cannot calculate targets before onboarding', async () => {
    const res = await request(app).post(`${api}/goals/calculate`).set(a.auth).send({ goalType: 'lose', weeklyPaceKg: 0.5 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PROFILE_INCOMPLETE');
  });

  it('makes no account without agreeing to the terms', async () => {
    const { acceptedTerms: _, ...unagreed } = onboarding;
    const res = await request(app).post(`${api}/profile/onboarding`).set(a.auth).send(unagreed);
    expect(res.status).toBe(400);
  });

  it('saves profile, weight, goal and settings together', async () => {
    const res = await request(app).post(`${api}/profile/onboarding`).set(a.auth).send(onboarding);
    expect(res.status).toBe(200);
    expect(res.body.data.goal).toMatchObject({ caloriesKcal: 2161, proteinG: 128, isCustom: false });
    expect(res.body.data.profile.onboardingAnswers).toEqual({ habits: ['late dinner'] });
    expect(res.body.data.settings.waterGoalMl).toBe(3000);
  });

  it('is safe to repeat and keeps one goal and one weight', async () => {
    await request(app).post(`${api}/profile/onboarding`).set(a.auth).send(onboarding);
    const goals = await request(app).get(`${api}/goals`).set(a.auth);
    const weights = await request(app).get(`${api}/weight`).set(a.auth);
    expect(goals.body.data).toHaveLength(1);
    expect(weights.body.data).toHaveLength(1);
  });

  it('accepts custom targets', async () => {
    const res = await request(app).post(`${api}/goals`).set(a.auth).send({ goalType: 'lose', weeklyPaceKg: 0.5, proteinG: 150 });
    expect(res.body.data).toMatchObject({ proteinG: 150, isCustom: true, caloriesKcal: 2161 });
  });
});

describe('foods', () => {
  let customId: string;

  it('searches system foods', async () => {
    const res = await request(app).get(`${api}/foods?search=dal`).set(a.auth);
    expect(res.body.data.map((f: { name: string }) => f.name)).toContain('Dal tadka');
  });

  it('creates a custom food only its owner can see', async () => {
    const created = await request(app)
      .post(`${api}/foods`)
      .set(a.auth)
      .send({ name: 'E2E special', servingUnit: 'bowl', caloriesKcal: 200, proteinG: 10 });
    expect(created.status).toBe(201);
    customId = created.body.data.id;
    expect((await request(app).get(`${api}/foods/${customId}`).set(b.auth)).status).toBe(404);
    expect((await request(app).get(`${api}/foods?search=e2e special`).set(b.auth)).body.data).toHaveLength(0);
  });

  it('refuses to edit a system food', async () => {
    const [food] = (await request(app).get(`${api}/foods?search=idli`).set(a.auth)).body.data;
    expect((await request(app).patch(`${api}/foods/${food.id}`).set(a.auth).send({ caloriesKcal: 1 })).status).toBe(404);
  });
});

describe('meals and dashboard', () => {
  let mealId: string;

  it('logs a meal with items and totals', async () => {
    const res = await request(app).post(`${api}/meals`).set(a.auth).send({ mealType: 'lunch', inputMethod: 'typed', title: 'Dal roti', items: [roti, dal] });
    expect(res.status).toBe(201);
    expect(res.body.data.totals).toMatchObject({ caloriesKcal: 400, proteinG: 16 });
    mealId = res.body.data.id;
  });

  it("keeps one user's meals away from another", async () => {
    expect((await request(app).get(`${api}/meals/${mealId}`).set(b.auth)).status).toBe(404);
    expect((await request(app).delete(`${api}/meals/${mealId}`).set(b.auth)).status).toBe(404);
    expect((await request(app).get(`${api}/meals`).set(b.auth)).body.data).toHaveLength(0);
  });

  it('replaces items on edit', async () => {
    const res = await request(app).patch(`${api}/meals/${mealId}`).set(a.auth).send({ items: [dal] });
    expect(res.body.data.totals.caloriesKcal).toBe(180);
    expect(res.body.data.items).toHaveLength(1);
  });

  it('rejects a photo path from another user', async () => {
    const res = await request(app).post(`${api}/meals`).set(a.auth).send({ mealType: 'snack', inputMethod: 'camera', photoPath: `${b.id}/x.jpg`, items: [roti] });
    expect(res.status).toBe(400);
  });

  it('shows the day against targets with chart data', async () => {
    const res = await request(app).get(`${api}/dashboard/today`).set(a.auth);
    const day = res.body.data;
    expect(day.totals.caloriesKcal).toBe(180);
    expect(day.remaining.caloriesKcal).toBe(2161 - 180);
    expect(day.byMealType).toHaveLength(4);
    expect(day.macroSplit.protein.percent + day.macroSplit.carbs.percent + day.macroSplit.fat.percent).toBeGreaterThan(98);
    expect(day.streak).toBe(1);
  });

  it('returns a trend series with one point per day', async () => {
    const res = await request(app).get(`${api}/dashboard/trends?metric=protein&range=7d`).set(a.auth);
    expect(res.body.data.series).toHaveLength(7);
    expect(res.body.data.series[6].value).toBe(9);
  });

  it('tracks goal progress for the month', async () => {
    const res = await request(app).get(`${api}/goals/progress`).set(a.auth);
    expect(res.body.data.summary.daysLogged).toBe(1);
    expect(res.body.data.summary.loggingStreak.current).toBe(1);
  });
});

describe('meal plans', () => {
  it('logs a one-day template in one call', async () => {
    const plan = await request(app).post(`${api}/meal-plans`).set(a.auth).send({ name: 'Usual dinner', items: [{ mealType: 'dinner', ...roti }, { mealType: 'dinner', ...dal }] });
    expect(plan.status).toBe(201);
    const logged = await request(app).post(`${api}/meal-plans/${plan.body.data.id}/log`).set(a.auth).send({});
    expect(logged.body.data).toHaveLength(1);
    expect(logged.body.data[0]).toMatchObject({ mealType: 'dinner', inputMethod: 'meal_plan' });
    expect((await request(app).get(`${api}/meal-plans/${plan.body.data.id}`).set(b.auth)).status).toBe(404);
  });

  it('activates a plan and logs from it', async () => {
    expect((await request(app).post(`${api}/meal-plans/items/log`).set(a.auth).send({ mealType: 'breakfast' })).status).toBe(409);
    const plan = await request(app).post(`${api}/meal-plans`).set(a.auth).send({ name: 'Two days', durationDays: 2, items: [{ dayIndex: 1, mealType: 'breakfast', ...roti }, { dayIndex: 2, mealType: 'breakfast', ...dal }] });
    await request(app).post(`${api}/meal-plans/${plan.body.data.id}/activate`).set(a.auth);
    await request(app).post(`${api}/meal-plans/items/log`).set(a.auth).send({ mealType: 'breakfast' });
    const today = await request(app).get(`${api}/meal-plans/active/today`).set(a.auth);
    expect(today.body.data).toMatchObject({ dayIndex: 1, meals: [{ mealType: 'breakfast', logged: true }] });
  });
});

describe('water and settings', () => {
  it('adds up water against the goal', async () => {
    await request(app).post(`${api}/water`).set(a.auth).send({ amountMl: 500 });
    const res = await request(app).post(`${api}/water`).set(a.auth).send({ amountMl: 2500 });
    expect(res.body.data).toMatchObject({ totalMl: 3000, goalMl: 3000, goalMet: true });
    expect((await request(app).delete(`${api}/water/${res.body.data.logs[0].id}`).set(b.auth)).status).toBe(404);
  });

  it('updates reminder settings and rejects bad times', async () => {
    const ok = await request(app).patch(`${api}/settings`).set(a.auth).send({ waterReminderStyle: 'fake_call', dailyReportTime: '21:30' });
    expect(ok.body.data).toMatchObject({ waterReminderStyle: 'fake_call', dailyReportTime: '21:30:00' });
    expect((await request(app).patch(`${api}/settings`).set(a.auth).send({ dailyReportTime: '25:00' })).status).toBe(400);
  });
});

describe('exercise and favourite meals', () => {
  it('adds burned calories back to what is left for the day', async () => {
    const before = (await request(app).get(`${api}/dashboard/today`).set(a.auth)).body.data.remaining.caloriesKcal;
    const logged = await request(app).post(`${api}/exercise`).set(a.auth).send({ activity: 'badminton', name: 'Badminton', intensity: 'vigorous', durationMin: 120, caloriesKcal: 1120 });
    expect(logged.status).toBe(201);
    await request(app).post(`${api}/exercise`).set(a.auth).send({ activity: 'steps', name: 'Steps', steps: 6000, caloriesKcal: 270 });

    const day = (await request(app).get(`${api}/dashboard/today`).set(a.auth)).body.data;
    expect(day.exercise).toEqual({ burnedKcal: 1390, minutes: 120, steps: 6000 });
    expect(day.remaining.caloriesKcal).toBe(before + 1390);

    const logs = (await request(app).get(`${api}/exercise`).set(a.auth)).body.data.logs;
    expect(logs).toHaveLength(2);
    expect((await request(app).delete(`${api}/exercise/${logs[0].id}`).set(b.auth)).status).toBe(404);
    for (const log of logs) await request(app).delete(`${api}/exercise/${log.id}`).set(a.auth);
    expect((await request(app).get(`${api}/dashboard/today`).set(a.auth)).body.data.remaining.caloriesKcal).toBe(before);
  });

  it('keeps a tracked run and logs its calories once', async () => {
    const run = {
      id: crypto.randomUUID(),
      title: 'Morning run',
      startedAt: new Date().toISOString(),
      logDate: (await request(app).get(`${api}/dashboard/today`).set(a.auth)).body.data.date,
      distanceM: 5200,
      durationS: 1800,
      caloriesKcal: 416,
      route: [
        { lat: 12.9716, lng: 77.5946, t: 1, seg: 0 },
        { lat: 12.9726, lng: 77.5956, t: 2, seg: 0 },
      ],
    };
    expect((await request(app).post(`${api}/runs`).set(a.auth).send(run)).status).toBe(201);
    // Sent again, as the app does when it is not sure the run arrived: stored once, renamed.
    const again = await request(app).post(`${api}/runs`).set(a.auth).send({ ...run, title: 'Lake loop' });
    expect(again.body.data).toMatchObject({ id: run.id, title: 'Lake loop', distanceM: 5200, route: run.route });
    expect((await request(app).post(`${api}/runs`).set(b.auth).send(run)).status).toBe(409);

    const day = (await request(app).get(`${api}/exercise`).set(a.auth)).body.data;
    expect(day).toMatchObject({ burnedKcal: 416, minutes: 30 });
    // A tracked run is listed under the name it was given.
    expect(day.logs).toMatchObject([{ activity: 'running', title: 'Lake loop' }]);
    expect((await request(app).get(`${api}/runs`).set(a.auth)).body.data).toHaveLength(1);
    expect((await request(app).get(`${api}/runs`).set(b.auth)).body.data).toHaveLength(0);

    expect((await request(app).delete(`${api}/runs/${run.id}`).set(b.auth)).status).toBe(404);
    expect((await request(app).delete(`${api}/runs/${run.id}`).set(a.auth)).status).toBe(200);
    expect((await request(app).get(`${api}/exercise`).set(a.auth)).body.data.logs).toHaveLength(0);

    // A tracked walk is logged as walking, and comes back as a walk.
    const walk = { ...run, id: crypto.randomUUID(), title: 'Evening walk', kind: 'walk' };
    expect((await request(app).post(`${api}/runs`).set(a.auth).send(walk)).body.data).toMatchObject({ kind: 'walk' });
    expect((await request(app).get(`${api}/exercise`).set(a.auth)).body.data.logs).toMatchObject([{ activity: 'walking' }]);
    await request(app).delete(`${api}/runs/${walk.id}`).set(a.auth);

    // A tracked bike ride is logged as cycling, and comes back as a ride.
    const ride = { ...run, id: crypto.randomUUID(), title: 'Morning ride', kind: 'ride', maxSpeedKmh: 38.4, maxElevationM: 921 };
    expect((await request(app).post(`${api}/runs`).set(a.auth).send(ride)).body.data).toMatchObject({ kind: 'ride', maxSpeedKmh: 38.4, maxElevationM: 921 });
    expect((await request(app).get(`${api}/runs/${ride.id}`).set(a.auth)).body.data).toMatchObject({ kind: 'ride' });
    expect((await request(app).get(`${api}/exercise`).set(a.auth)).body.data.logs).toMatchObject([{ activity: 'cycling' }]);
    await request(app).delete(`${api}/runs/${ride.id}`).set(a.auth);
    // Anything else is turned away.
    expect((await request(app).post(`${api}/runs`).set(a.auth).send({ ...run, id: crypto.randomUUID(), kind: 'swim' })).status).toBe(400);
  });

  it('keeps one entry a day for the steps the phone counts', async () => {
    await request(app).put(`${api}/exercise/steps`).set(a.auth).send({ steps: 3000, caloriesKcal: 120 });
    const day = (await request(app).put(`${api}/exercise/steps`).set(a.auth).send({ steps: 5200, caloriesKcal: 208 })).body.data;
    expect(day).toMatchObject({ burnedKcal: 208, steps: 5200 });
    expect(day.logs).toMatchObject([{ activity: 'steps_auto', steps: 5200 }]);
    const cleared = (await request(app).put(`${api}/exercise/steps`).set(a.auth).send({ steps: 0, caloriesKcal: 0 })).body.data;
    expect(cleared.logs).toHaveLength(0);
  });

  it('keeps the name a user gives an activity', async () => {
    const walk = { activity: 'walking', title: '  Sunday morning walk ', intensity: 'light', durationMin: 40, caloriesKcal: 130 };
    const [log] = (await request(app).post(`${api}/exercise`).set(a.auth).send(walk)).body.data.logs;
    expect(log).toMatchObject({ activity: 'walking', title: 'Sunday morning walk' });

    const renamed = await request(app).patch(`${api}/exercise/${log.id}`).set(a.auth).send({ title: 'Walk with friend' });
    expect(renamed.body.data.logs).toMatchObject([{ title: 'Walk with friend' }]);
    expect((await request(app).patch(`${api}/exercise/${log.id}`).set(b.auth).send({ title: 'Mine' })).status).toBe(404);
    expect((await request(app).patch(`${api}/exercise/${log.id}`).set(a.auth).send({ title: 'x'.repeat(61) })).status).toBe(400);

    // An empty name takes the name away; an activity logged without one has none.
    const cleared = await request(app).patch(`${api}/exercise/${log.id}`).set(a.auth).send({ title: '' });
    expect(cleared.body.data.logs).toMatchObject([{ title: null }]);
    await request(app).delete(`${api}/exercise/${log.id}`).set(a.auth);
  });

  it('rejects an activity without calories', async () => {
    const res = await request(app).post(`${api}/exercise`).set(a.auth).send({ activity: 'running', name: 'Running', durationMin: 30 });
    expect(res.status).toBe(400);
  });

  it('keeps favourite meals for one-tap re-logging', async () => {
    const [meal] = (await request(app).get(`${api}/meals`).set(a.auth)).body.data;
    expect((await request(app).put(`${api}/meals/${meal.id}/favorite`).set(b.auth)).status).toBe(404);
    expect((await request(app).put(`${api}/meals/${meal.id}/favorite`).set(a.auth)).body.data).toEqual({ isFavorite: true });

    const favorites = (await request(app).get(`${api}/meals/favorites`).set(a.auth)).body.data;
    expect(favorites).toHaveLength(1);
    expect(favorites[0]).toMatchObject({ id: meal.id, isFavorite: true });

    // A copy is a new meal, not another favourite.
    const copy = await request(app).post(`${api}/meals/${meal.id}/relog`).set(a.auth).send({});
    expect(copy.body.data.isFavorite).toBe(false);
    await request(app).delete(`${api}/meals/${copy.body.data.id}`).set(a.auth);

    await request(app).delete(`${api}/meals/${meal.id}/favorite`).set(a.auth);
    expect((await request(app).get(`${api}/meals/favorites`).set(a.auth)).body.data).toHaveLength(0);
  });
});

describe('AI and reports (fake provider)', () => {
  it('analyses text into draft items that can be logged', async () => {
    const analysis = await request(app).post(`${api}/ai/analyze`).set(a.auth).send({ type: 'text', text: 'dal and two roti' });
    expect(analysis.status).toBe(200);
    expect(analysis.body.data.items.length).toBeGreaterThan(0);
    const meal = await request(app).post(`${api}/meals`).set(a.auth).send({ mealType: 'snack', inputMethod: 'typed', aiAnalysisId: analysis.body.data.analysisId, items: analysis.body.data.items });
    expect(meal.status).toBe(201);
    const stolen = await request(app).post(`${api}/meals`).set(b.auth).send({ mealType: 'snack', inputMethod: 'typed', aiAnalysisId: analysis.body.data.analysisId, items: analysis.body.data.items });
    expect(stolen.status).toBe(400);
  });

  it('adds a food by name once, with a rating, and finds it the next time', async () => {
    // A name that cannot already be in the list, so the (fake) AI is asked.
    const first = await request(app).post(`${api}/ai/foods/estimate`).set(a.auth).send({ name: `e2e dish ${Date.now()}` });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ name: 'Mock chole kulche', source: 'system', caloriesKcal: 520 });
    expect(first.body.data.rating.grade).toMatch(/^[A-E]$/);
    // Another user typing the name it was saved under gets the same food, without a second AI call.
    const again = await request(app).post(`${api}/ai/foods/estimate`).set(b.auth).send({ name: 'mock CHOLE kulche' });
    expect(again.body.data.id).toBe(first.body.data.id);
    await sqlClient`delete from foods where id = ${first.body.data.id}`;
  });

  it('analyses a photo sent with the request, without storing it', async () => {
    const imageBase64 = Buffer.alloc(600, 7).toString('base64');
    const analysis = await request(app).post(`${api}/ai/analyze`).set(a.auth).send({ type: 'image', imageBase64 });
    expect(analysis.status).toBe(200);
    expect(analysis.body.data).toMatchObject({ kind: 'meal' });
    expect(analysis.body.data.items.length).toBeGreaterThan(0);
    const record = await request(app).get(`${api}/ai/analyses/${analysis.body.data.analysisId}`).set(a.auth);
    expect(record.body.data).toMatchObject({ inputType: 'image_input', imagePath: null });
    expect((await request(app).post(`${api}/ai/analyze`).set(a.auth).send({ type: 'image', imageBase64: 'not base64!'.repeat(20) })).status).toBe(400);
  });

  it('recommends meals', async () => {
    const res = await request(app).post(`${api}/ai/recommendations/meals`).set(a.auth).send({ mealType: 'dinner' });
    expect(res.body.data.suggestions[0].items.length).toBeGreaterThan(0);
  });

  it('builds the daily report', async () => {
    const res = await request(app).get(`${api}/reports/daily`).set(a.auth);
    expect(res.body.data.headline).toBeTruthy();
    expect(res.body.data.mealsLogged).toBeGreaterThan(0);
    expect(res.body.data.insights.motivation).toBeTruthy();
  });

  it('gives the report as a picture or a PDF, in the format asked for', async () => {
    const picture = await request(app).get(`${api}/reports/daily/file`).set(a.auth);
    expect(picture.status).toBe(200);
    expect(picture.headers['content-type']).toBe('image/png');
    const pdf = await request(app).get(`${api}/reports/daily/file?format=pdf`).set(a.auth);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toMatch(/getfit360-report-\d{4}-\d{2}-\d{2}\.pdf/);
    const forApp = await request(app).get(`${api}/reports/daily/file?format=pdf&encoding=base64`).set(a.auth);
    expect(Buffer.from(forApp.body.data.base64, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
    expect((await request(app).get(`${api}/reports/daily/file`)).status).toBe(401);
  });

  it('keeps the meal times the user sets', async () => {
    const before = (await request(app).get(`${api}/settings`).set(a.auth)).body.data;
    expect(before).toMatchObject({ mealReminderEnabled: false, mealTimes: { breakfast: '08:30', lunch: '13:00', snack: '17:00', dinner: '20:30' } });
    const mealTimes = { breakfast: '07:15', lunch: '12:30', snack: null, dinner: '21:00' };
    const res = await request(app).patch(`${api}/settings`).set(a.auth).send({ mealReminderEnabled: true, mealTimes });
    expect(res.body.data).toMatchObject({ mealReminderEnabled: true, mealTimes });
    expect((await request(app).patch(`${api}/settings`).set(a.auth).send({ mealTimes: { ...mealTimes, lunch: '25:00' } })).status).toBe(400);
    expect((await request(app).patch(`${api}/settings`).set(a.auth).send({ mealTimes: { breakfast: '07:15' } })).status).toBe(400);

    // A meal reminder is a notification unless an alarm is asked for; there is no call for a meal.
    expect(before.mealReminderStyle).toBe('notification');
    const alarm = await request(app).patch(`${api}/settings`).set(a.auth).send({ mealReminderStyle: 'alarm' });
    expect(alarm.body.data.mealReminderStyle).toBe('alarm');
    expect((await request(app).patch(`${api}/settings`).set(a.auth).send({ mealReminderStyle: 'fake_call' })).status).toBe(400);
  });

  it('remembers the report format chosen in settings', async () => {
    expect((await request(app).get(`${api}/settings`).set(a.auth)).body.data.reportFormat).toBe('image');
    const res = await request(app).patch(`${api}/settings`).set(a.auth).send({ reportFormat: 'pdf' });
    expect(res.body.data.reportFormat).toBe('pdf');
    expect((await request(app).patch(`${api}/settings`).set(a.auth).send({ reportFormat: 'docx' })).status).toBe(400);
  });

  it('hides the job endpoint without the secret', async () => {
    expect((await request(app).post(`${api}/reports/jobs/daily`).send({})).status).toBe(404);
  });
});

describe('sharing reports with another user', () => {
  const shares = `${api}/shares`;
  const day = new Date().toISOString().slice(0, 10);
  let bName: string;
  let shareId: string;

  it('needs a real username, and something logged', async () => {
    bName = `E2Eb_${Date.now().toString(36)}`;
    await request(app).patch(`${api}/profile`).set(b.auth).send({ username: bName });
    const unknown = await request(app).post(shares).set(a.auth).send({ username: 'nobody_has_this_name' });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toMatchObject({ code: 'USER_NOT_FOUND', message: 'No one has that username. Please enter a valid username' });
    await request(app).post(`${api}/meals`).set(a.auth).send({ mealType: 'lunch', inputMethod: 'manual', logDate: day, items: [roti, dal] });
  });

  it('shares a day, tells the other person, and keeps the report as it was', async () => {
    const sent = await request(app).post(shares).set(a.auth).send({ username: bName.toUpperCase(), date: day });
    expect(sent.status).toBe(201);
    expect(sent.body.data).toMatchObject({ date: day, to: { id: b.id, username: bName } });
    shareId = sent.body.data.id;

    expect((await request(app).get(`${shares}/summary`).set(b.auth)).body.data).toMatchObject({ unseen: 1 });
    const incoming = (await request(app).get(`${shares}/people`).set(b.auth)).body.data;
    expect(incoming.people).toMatchObject([{ user: { id: a.id }, reports: 1, unseen: 1 }]);
    const outgoing = (await request(app).get(`${shares}/people`).query({ direction: 'out' }).set(a.auth)).body.data;
    expect(outgoing.people).toMatchObject([{ user: { id: b.id }, reports: 1, unseen: 0 }]);

    const list = (await request(app).get(`${shares}/with/${a.id}`).set(b.auth)).body.data;
    expect(list.reports).toMatchObject([{ id: shareId, date: day, seen: false, auto: false }]);
    const opened = (await request(app).get(`${shares}/${shareId}`).set(b.auth)).body.data;
    expect(opened).toMatchObject({ date: day, isMine: false, from: { id: a.id }, report: { date: day } });
    expect(opened.report.meals.some((m: { mealType: string }) => m.mealType === 'lunch')).toBe(true);
    // Opening it is what marks it as seen.
    expect((await request(app).get(`${shares}/summary`).set(b.auth)).body.data).toMatchObject({ unseen: 0 });
  });

  it('shows a report only to the two people it is between, and lets the sender take it back', async () => {
    const c = await makeUser('c');
    expect((await request(app).get(`${shares}/${shareId}`).set(c.auth)).status).toBe(404);
    expect((await request(app).delete(`${shares}/${shareId}`).set(c.auth)).status).toBe(404);
    // Sharing the same day again replaces the report and counts as new.
    const again = await request(app).post(shares).set(a.auth).send({ username: bName, date: day });
    expect(again.body.data.id).toBe(shareId);
    expect((await request(app).get(`${shares}/summary`).set(b.auth)).body.data).toMatchObject({ unseen: 1 });
    expect((await request(app).delete(`${shares}/${shareId}`).set(a.auth)).status).toBe(200);
    expect((await request(app).get(`${shares}/people`).set(b.auth)).body.data.people).toEqual([]);
    await db.delete(users).where(inArray(users.id, [c.id]));
  });

  it('no longer has the ask-and-accept dietitian routes, and keeps the fields the app still reads', async () => {
    expect((await request(app).get(`${shares}/dietitian`).set(a.auth)).status).toBe(400);
    expect((await request(app).post(`${shares}/dietitian/clients`).set(a.auth).send({ username: bName })).status).toBe(404);
    expect((await request(app).get(`${shares}/summary`).set(b.auth)).body.data).toEqual({ unseen: 0, requests: 0 });
    expect((await request(app).get(`${shares}/people`).set(b.auth)).body.data).toEqual({ people: [], auto: [] });
  });
});

describe('dietitian mode', () => {
  const dietitian = `${api}/dietitian`;
  const clients = `${dietitian}/clients`;
  const stamp = Date.now();
  const email = `e2e-otp-client-${stamp}@example.com`;
  const username = `E2Ec_${stamp.toString(36)}`;
  const logged = vi.spyOn(logger, 'warn');
  const lastCode = () => (logged.mock.calls.at(-1)?.[0] as unknown as { code: string }).code;
  const wrongFor = (code: string) => (code === '0000' ? '0001' : '0000');
  const accountsWith = async (address: string) => (await sqlClient`select id from users where email = ${address}`).length;
  let aEmail: string;
  let bEmail: string;
  let bName: string;
  /** The client the dietitian creates, signed in as themselves. */
  let c: TestUser;
  /** Someone who is nobody's client. */
  let d: TestUser;
  let code = '';
  let planId: string;

  beforeAll(async () => {
    d = await makeUser('d');
    aEmail = (await sqlClient`select email from users where id = ${a.id}`)[0].email as string;
    bEmail = (await sqlClient`select email from users where id = ${b.id}`)[0].email as string;
    bName = (await sqlClient`select username from profiles where id = ${b.id}`)[0].username as string;
  });

  afterAll(async () => {
    await setDietitian(aEmail, false);
    await db.delete(users).where(inArray(users.id, [c, d].filter(Boolean).map(u => u.id)));
  });

  it('is closed to an account that is not a dietitian', async () => {
    expect((await request(app).get(`${dietitian}/me`).set(a.auth)).body.data).toEqual({ isDietitian: false, dietitians: [] });
    expect((await request(app).get(`${api}/auth/me`).set(a.auth)).body.data.user.isDietitian).toBe(false);
    const list = await request(app).get(clients).set(a.auth);
    expect(list.status).toBe(403);
    expect(list.body.error.code).toBe('NOT_A_DIETITIAN');
    expect((await request(app).post(`${clients}/invite`).set(a.auth).send({ email })).status).toBe(403);
    expect((await request(app).post(`${clients}/verify`).set(a.auth).send({ email, code: '1234' })).status).toBe(403);
    expect((await request(app).get(`${clients}/${b.id}`).set(a.auth)).status).toBe(403);
    expect((await request(app).get(`${clients}/${b.id}/day`).set(a.auth)).status).toBe(403);
    expect((await request(app).get(clients)).status).toBe(401);
  });

  it('opens once the email is on the dietitians list', async () => {
    await setDietitian(aEmail, true, 'Dr. E2E');
    expect((await request(app).get(`${api}/auth/me`).set(a.auth)).body.data.user.isDietitian).toBe(true);
    expect((await request(app).get(`${dietitian}/me`).set(a.auth)).body.data.isDietitian).toBe(true);
    expect((await request(app).get(clients).set(a.auth)).body.data).toEqual([]);
  });

  it('checks the email and the username before any code is sent', async () => {
    const own = await request(app).post(`${clients}/invite`).set(a.auth).send({ email: aEmail.toUpperCase() });
    expect(own.status).toBe(400);
    expect(own.body.error.code).toBe('OWN_EMAIL');
    expect((await request(app).post(`${clients}/invite`).set(a.auth).send({ email: 'not an email' })).status).toBe(400);

    const taken = await request(app).post(`${clients}/invite`).set(a.auth).send({ email, username: bName.toUpperCase() });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('USERNAME_TAKEN');
    const bad = await request(app).post(`${clients}/invite`).set(a.auth).send({ email, username: 'a b' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatchObject({ code: 'VALIDATION_ERROR', message: 'Use only letters, numbers and _ # @ -' });
    // None of those sent anything: the first real request is not made to wait.
    expect(await accountsWith(email)).toBe(0);
  });

  it('sends a code to the new client and creates nothing until it is entered', async () => {
    const sent = await request(app).post(`${clients}/invite`).set(a.auth).send({ email, username });
    expect(sent.status).toBe(200);
    expect(sent.body.data).toEqual({ email, existingAccount: false, resendAfterSec: 30 });
    code = lastCode();
    expect(code).toMatch(/^\d{4}$/);
    expect(await accountsWith(email)).toBe(0);

    const again = await request(app).post(`${clients}/invite`).set(a.auth).send({ email, username });
    expect(again.status).toBe(429);
    expect(again.body.error.details.retryAfterSec).toBeGreaterThan(0);
  });

  it('rejects a wrong code like every other code, and a code used for something else', async () => {
    const wrong = await request(app).post(`${clients}/verify`).set(a.auth).send({ email, code: wrongFor(code), username });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toMatchObject({ code: 'INVALID_OTP', details: { attemptsLeft: 4 } });
    // The code is the dietitian's to enter: it does not sign anyone in.
    expect((await request(app).post(`${api}/auth/otp/verify`).send({ channel: 'email', email, token: code })).status).toBe(401);
    expect((await request(app).post(`${clients}/verify`).set(a.auth).send({ email, code: '12' })).status).toBe(400);
    expect(await accountsWith(email)).toBe(0);
  });

  it('creates the account with the username and makes it a client at once', async () => {
    const res = await request(app).post(`${clients}/verify`).set(a.auth).send({ email, code, username });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      created: true,
      client: {
        user: { username, name: username, email, firstName: null, lastName: null },
        onboarded: false,
        lastLoggedOn: null,
        today: { caloriesKcal: 0, targetKcal: null, proteinG: 0, mealsLogged: 0, waterMl: 0, waterGoalMl: 2500 },
        streak: 0,
        unreadMessages: 0,
        notes: null,
      },
    });
    expect(res.body.data.client.since).toBeTruthy();
    const clientId = res.body.data.client.user.id as string;

    // The client signs in with that email and finds the account, and their dietitian.
    const { user, created } = await userForVerifiedEmail(email);
    expect(created).toBe(false);
    expect(user.id).toBe(clientId);
    c = { id: user.id, auth: { Authorization: `Bearer ${(await createSession(user, 'dev', NO_META)).accessToken}` } };
    const mine = (await request(app).get(`${dietitian}/me`).set(c.auth)).body.data;
    expect(mine).toMatchObject({ isDietitian: false, dietitians: [{ user: { id: a.id } }] });
    expect((await request(app).get(`${api}/auth/me`).set(c.auth)).body.data.user).toMatchObject({ onboardingCompleted: false, isDietitian: false });

    // A code works once, and the same person cannot be added twice.
    expect((await request(app).post(`${clients}/verify`).set(a.auth).send({ email, code })).status).toBe(409);
    const twice = await request(app).post(`${clients}/invite`).set(a.auth).send({ email });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('ALREADY_CLIENT');
  });

  it('links an email that already has an account, leaving its username alone', async () => {
    const sent = await request(app).post(`${clients}/invite`).set(a.auth).send({ email: bEmail, username: 'ignored_name' });
    expect(sent.body.data).toMatchObject({ email: bEmail, existingAccount: true });
    const res = await request(app).post(`${clients}/verify`).set(a.auth).send({ email: bEmail, code: lastCode(), username: 'ignored_name' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ created: false, client: { user: { id: b.id, username: bName } } });

    const list = (await request(app).get(clients).set(a.auth)).body.data as { user: { id: string; name: string } }[];
    expect(list.map(x => x.user.id).sort()).toEqual([b.id, c.id].sort());
    const names = list.map(x => x.user.name);
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' })));
  });

  it("never shows a dietitian someone who is not her client, or a client another account's clients", async () => {
    for (const path of ['', '/day', '/progress', '/plans']) {
      const res = await request(app).get(`${clients}/${d.id}${path}`).set(a.auth);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
    expect((await request(app).put(`${clients}/${d.id}/notes`).set(a.auth).send({ notes: 'x' })).status).toBe(404);
    expect((await request(app).put(`${clients}/${d.id}/goal`).set(a.auth).send({ goalType: 'maintain' })).status).toBe(404);
    expect((await request(app).post(`${clients}/${d.id}/onboarding`).set(a.auth).send(onboarding)).status).toBe(404);
    // The client is not a dietitian: their dietitian's page is closed to them.
    expect((await request(app).get(`${clients}/${a.id}`).set(c.auth)).status).toBe(403);
  });

  it('answers the first-run questions for the client, once', async () => {
    const { fullName: _name, ...answers } = onboarding;
    // The goal cannot be set before the body details are known.
    expect((await request(app).put(`${clients}/${c.id}/goal`).set(a.auth).send({ goalType: 'maintain' })).body.error.code).toBe('PROFILE_INCOMPLETE');
    expect((await request(app).post(`${clients}/${c.id}/onboarding`).set(a.auth).send({ ...answers, heightCm: 5 })).status).toBe(400);

    const res = await request(app).post(`${clients}/${c.id}/onboarding`).set(a.auth).send({ ...answers, username: 'not_used' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ user: { id: c.id, username }, onboarded: true, today: { targetKcal: 2161, waterGoalMl: 3000 } });

    // The client lands on the home page: nothing left to answer.
    const me = (await request(app).get(`${api}/auth/me`).set(c.auth)).body.data;
    expect(me.user.onboardingCompleted).toBe(true);
    expect(me.profile).toMatchObject({ username, sex: 'male', timezone: 'Asia/Kolkata' });

    const again = await request(app).post(`${clients}/${c.id}/onboarding`).set(a.auth).send(answers);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_ONBOARDED');
  });

  it("shows the client's day live, their progress and their overview", async () => {
    await request(app).post(`${api}/meals`).set(c.auth).send({ mealType: 'lunch', inputMethod: 'typed', items: [roti, dal] });
    await request(app).post(`${api}/water`).set(c.auth).send({ amountMl: 750 });
    const own = (await request(app).get(`${api}/dashboard/today`).set(c.auth)).body.data;

    const live = await request(app).get(`${clients}/${c.id}/day`).set(a.auth);
    expect(live.status).toBe(200);
    expect(live.body.data.day).toEqual(own);
    expect(live.body.data.report).toMatchObject({ date: own.date, mealsLogged: 1, totals: { caloriesKcal: 400 }, streak: 1 });
    expect(live.body.data.report.meals).toHaveLength(1);

    // A past day, back to before the account existed: an empty day, not an error.
    const past = await request(app).get(`${clients}/${c.id}/day`).query({ date: '2026-01-15' }).set(a.auth);
    expect(past.body.data.day).toMatchObject({ date: '2026-01-15', meals: [], totals: { caloriesKcal: 0 } });
    expect(past.body.data.report.date).toBe('2026-01-15');
    expect((await request(app).get(`${clients}/${c.id}/day`).query({ date: 'yesterday' }).set(a.auth)).status).toBe(400);

    const [summary] = ((await request(app).get(clients).set(a.auth)).body.data as { user: { id: string } }[]).filter(x => x.user.id === c.id);
    expect(summary).toMatchObject({
      lastLoggedOn: own.date,
      today: { date: own.date, caloriesKcal: 400, targetKcal: 2161, proteinG: 16, mealsLogged: 1, waterMl: 750, waterGoalMl: 3000 },
      streak: own.streak,
    });

    const progress = (await request(app).get(`${clients}/${c.id}/progress`).query({ from: own.date, to: own.date }).set(a.auth)).body.data;
    expect(progress).toMatchObject({ from: own.date, to: own.date, summary: { days: 1, daysLogged: 1 } });
    expect(progress.days).toMatchObject([{ date: own.date, logged: true, caloriesKcal: 400 }]);

    const overview = (await request(app).get(`${clients}/${c.id}`).set(a.auth)).body.data;
    expect(overview.client).toMatchObject({ user: { id: c.id, email }, onboarded: true });
    expect(overview.profile).toEqual({ dateOfBirth: '1996-05-10', sex: 'male', heightCm: 175, activityLevel: 'moderate', dietPreference: 'vegetarian', unitSystem: 'metric' });
    expect(overview.goal).toMatchObject({ goalType: 'lose', caloriesKcal: 2161 });
    expect(overview.weights).toMatchObject([{ weightKg: 80, loggedOn: own.date }]);
    expect(overview.progress.days).toHaveLength(30);
    expect(overview.progress).toMatchObject({ to: own.date, summary: { daysLogged: 1 } });
  });

  it('keeps private notes about a client', async () => {
    const saved = await request(app).put(`${clients}/${c.id}/notes`).set(a.auth).send({ notes: '  Prefers early dinners  ' });
    expect(saved.body.data).toMatchObject({ user: { id: c.id }, notes: 'Prefers early dinners' });
    expect((await request(app).put(`${clients}/${c.id}/notes`).set(a.auth).send({ notes: 'x'.repeat(5001) })).status).toBe(400);
    // Never shown to the client.
    expect(JSON.stringify((await request(app).get(`${dietitian}/me`).set(c.auth)).body.data)).not.toContain('early dinners');
    expect((await request(app).put(`${clients}/${c.id}/notes`).set(a.auth).send({ notes: '' })).body.data.notes).toBeNull();
  });

  it("sets the client's goal", async () => {
    const res = await request(app).put(`${clients}/${c.id}/goal`).set(a.auth).send({ goalType: 'maintain', proteinG: 140 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ goalType: 'maintain', proteinG: 140, isCustom: true, effectiveTo: null });
    expect((await request(app).get(`${api}/goals/current`).set(c.auth)).body.data).toMatchObject({ id: res.body.data.id, goalType: 'maintain', proteinG: 140 });
    expect((await request(app).put(`${clients}/${c.id}/goal`).set(a.auth).send({ goalType: 'fly' })).status).toBe(400);
  });

  it("makes, changes and switches the client's meal plans, which the client sees as their own", async () => {
    const plans = `${clients}/${c.id}/plans`;
    // A food only the dietitian can see: the item is kept, without the link to her food.
    const food = (await request(app).post(`${api}/foods`).set(a.auth).send({ name: 'E2E dietitian special', servingUnit: 'bowl', caloriesKcal: 200 })).body.data;
    const made = await request(app)
      .post(plans)
      .set(a.auth)
      .send({ name: 'From your dietitian', durationDays: 2, activate: true, items: [{ dayIndex: 1, mealType: 'breakfast', foodId: food.id, ...roti }, { dayIndex: 2, mealType: 'breakfast', ...dal }] });
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ name: 'From your dietitian', fromDietitian: true, isActive: true, durationDays: 2 });
    expect(made.body.data.items).toMatchObject([{ name: 'Roti', foodId: null }, { name: 'Dal' }]);
    planId = made.body.data.id;

    // The client: it is in their own list, marked, already the plan they follow, and theirs to change.
    const own = (await request(app).get(`${api}/meal-plans`).set(c.auth)).body.data as { id: string; fromDietitian: boolean }[];
    expect(own.find(p => p.id === planId)).toMatchObject({ fromDietitian: true, isActive: true, isOwn: true });
    expect((await request(app).get(`${api}/meal-plans/active/today`).set(c.auth)).body.data).toMatchObject({ plan: { id: planId }, dayIndex: 1 });
    const mine = await request(app).post(`${api}/meal-plans`).set(c.auth).send({ name: 'My own', items: [{ mealType: 'dinner', ...dal }] });
    expect(mine.body.data.fromDietitian).toBe(false);

    const listed = (await request(app).get(plans).set(a.auth)).body.data as { id: string }[];
    expect(listed.map(p => p.id)).toEqual(expect.arrayContaining([planId, mine.body.data.id]));
    expect((await request(app).get(`${plans}/${planId}`).set(a.auth)).body.data).toMatchObject({ id: planId, fromDietitian: true });

    const renamed = await request(app).patch(`${plans}/${planId}`).set(a.auth).send({ name: 'Week one' });
    expect(renamed.body.data).toMatchObject({ name: 'Week one', fromDietitian: true });
    expect(renamed.body.data.items).toHaveLength(2);

    const off = await request(app).post(`${plans}/deactivate`).set(a.auth);
    expect(off.status).toBe(200);
    expect((off.body.data as { isActive: boolean }[]).some(p => p.isActive)).toBe(false);
    expect((await request(app).get(`${api}/meal-plans/active/today`).set(c.auth)).body.data.plan).toBeNull();
    // "Use this plan", this time the client's own one.
    const on = await request(app).post(`${plans}/${mine.body.data.id}/activate`).set(a.auth);
    expect((on.body.data as { id: string; isActive: boolean }[]).filter(p => p.isActive).map(p => p.id)).toEqual([mine.body.data.id]);

    // Not another account's plans, and not through a client who is not hers.
    expect((await request(app).get(`${plans}/${crypto.randomUUID()}`).set(a.auth)).status).toBe(404);
    expect((await request(app).post(`${clients}/${d.id}/plans`).set(a.auth).send({ name: 'x', items: [{ mealType: 'dinner', ...dal }] })).status).toBe(404);

    expect((await request(app).delete(`${plans}/${planId}`).set(a.auth)).body.data).toEqual({ id: planId });
    expect(((await request(app).get(`${api}/meal-plans`).set(c.auth)).body.data as { id: string }[]).some(p => p.id === planId)).toBe(false);
    await request(app).delete(`${api}/foods/${food.id}`).set(a.auth);
  });
});

describe('chat between a dietitian and a client', () => {
  const chat = `${api}/chat`;
  let c: TestUser;
  let d: TestUser;
  let aEmail: string;
  type Message = { id: string; isMine: boolean; body: string; reaction: string | null; createdAt: string; deliveredAt: string | null; readAt: string | null };
  const messagesOf = async (user: TestUser, other: TestUser, query = '') =>
    (await request(app).get(`${chat}/${other.id}/messages${query}`).set(user.auth)).body.data as { user: { id: string }; messages: Message[]; hasMore: boolean };
  /** A message as someone sees it without their looking marking anything: read straight from the table. */
  const stored = async (id: string) => (await sqlClient`select delivered_at, read_at, reaction from chat_messages where id = ${id}::uuid`)[0];

  beforeAll(async () => {
    [c, d] = await Promise.all([makeUser('chat-c'), makeUser('chat-d')]);
    aEmail = (await sqlClient`select email from users where id = ${a.id}`)[0].email as string;
    await setDietitian(aEmail, true, 'Dr. E2E');
    // c becomes a's client; d is nobody's.
    await sqlClient`insert into dietitian_clients (dietitian_id, client_id, status, accepted_at) values (${a.id}::uuid, ${c.id}::uuid, 'active', now())`;
    // A clean slate with b, whom the tests above linked to a.
    await sqlClient`delete from dietitian_clients where dietitian_id = ${a.id}::uuid and client_id = ${b.id}::uuid`;
  });

  afterAll(async () => {
    await setDietitian(aEmail, false);
    await db.delete(users).where(inArray(users.id, [c, d].filter(Boolean).map(u => u.id)));
  });

  it('lists every person one can write to, before anything is said', async () => {
    expect((await request(app).get(`${chat}/threads`)).status).toBe(401);
    expect((await request(app).get(`${chat}/threads`).set(a.auth)).body.data).toMatchObject([{ user: { id: c.id }, role: 'client', lastMessage: null, unread: 0 }]);
    expect((await request(app).get(`${chat}/threads`).set(c.auth)).body.data).toMatchObject([{ user: { id: a.id }, role: 'dietitian', lastMessage: null, unread: 0 }]);
    expect((await request(app).get(`${chat}/threads`).set(d.auth)).body.data).toEqual([]);
    expect(await messagesOf(a, c)).toMatchObject({ user: { id: c.id }, messages: [], hasMore: false });
  });

  it('is only between a dietitian and their client', async () => {
    for (const [from, to] of [[d, a], [a, d], [c, d], [a, a]] as const) {
      const sent = await request(app).post(`${chat}/${to.id}/messages`).set(from.auth).send({ body: 'Hello' });
      expect(sent.status).toBe(404);
      expect((await request(app).get(`${chat}/${to.id}/messages`).set(from.auth)).status).toBe(404);
    }
    expect((await request(app).post(`${chat}/${c.id}/messages`).set(a.auth).send({ body: '   ' })).status).toBe(400);
    expect((await request(app).post(`${chat}/${c.id}/messages`).set(a.auth).send({ body: 'x'.repeat(1001) })).status).toBe(400);
  });

  it('goes from one tick to two grey ones when the push reaches the phone', async () => {
    const sent = await request(app).post(`${chat}/${a.id}/messages`).set(c.auth).send({ body: '  Is poha fine for breakfast?  ' });
    expect(sent.status).toBe(201);
    expect(sent.body.data).toMatchObject({ senderId: c.id, isMine: true, body: 'Is poha fine for breakfast?', reaction: null, deliveredAt: null, readAt: null });
    const id = sent.body.data.id as string;

    expect((await request(app).get(`${chat}/unread`).set(a.auth)).body.data).toEqual({ unread: 1 });
    expect((await request(app).get(`${chat}/unread`).set(c.auth)).body.data).toEqual({ unread: 0 });
    // Counting the unread ones is not an arrival.
    expect((await messagesOf(c, a)).messages).toMatchObject([{ id, deliveredAt: null, readAt: null }]);

    // The dietitian's phone gets the push and says so.
    expect((await request(app).post(`${chat}/delivered`)).status).toBe(401);
    expect((await request(app).post(`${chat}/delivered`).set(a.auth)).body.data).toEqual({ delivered: 1 });
    expect((await request(app).post(`${chat}/delivered`).set(a.auth)).body.data).toEqual({ delivered: 0 });
    const seenBySender = (await messagesOf(c, a)).messages[0];
    expect(seenBySender.deliveredAt).toBeTruthy();
    expect(seenBySender.readAt).toBeNull();

    // The dietitian's list of clients counts it too.
    const list = (await request(app).get(`${api}/dietitian/clients`).set(a.auth)).body.data as { user: { id: string }; unreadMessages: number }[];
    expect(list.find(x => x.user.id === c.id)).toMatchObject({ unreadMessages: 1 });
  });

  it('turns the ticks grey when the list is fetched and blue when the conversation is opened', async () => {
    const sent = (await request(app).post(`${chat}/${c.id}/messages`).set(a.auth).send({ body: 'Yes, with peanuts.' })).body.data as Message;
    expect(sent).toMatchObject({ isMine: true, deliveredAt: null, readAt: null });
    expect(await stored(sent.id)).toMatchObject({ delivered_at: null, read_at: null });

    // No push arrived: the client's app fetching its conversations is the arrival.
    const threads = (await request(app).get(`${chat}/threads`).set(c.auth)).body.data;
    expect(threads).toMatchObject([{ user: { id: a.id }, role: 'dietitian', unread: 1, lastMessage: { id: sent.id, isMine: false, body: 'Yes, with peanuts.' } }]);
    const grey = await stored(sent.id);
    expect(grey.delivered_at).toBeTruthy();
    expect(grey.read_at).toBeNull();

    // The client opens the conversation: read, for both of them.
    const opened = await messagesOf(c, a);
    expect(opened.messages.map(m => m.body)).toEqual(['Is poha fine for breakfast?', 'Yes, with peanuts.']);
    expect(opened.messages[1].readAt).toBeTruthy();
    const blue = (await messagesOf(a, c)).messages.find(m => m.id === sent.id)!;
    expect(blue.deliveredAt).toBeTruthy();
    expect(blue.readAt).toBeTruthy();
    // The dietitian opening it read the client's message as well.
    expect((await request(app).get(`${chat}/unread`).set(a.auth)).body.data).toEqual({ unread: 0 });
    expect((await request(app).get(`${chat}/unread`).set(c.auth)).body.data).toEqual({ unread: 0 });
    expect((await request(app).get(`${chat}/threads`).set(a.auth)).body.data).toMatchObject([{ unread: 0, lastMessage: { id: sent.id, isMine: true } }]);
  });

  it('lets only the receiver put one emoji on a message, change it and take it off', async () => {
    const [fromClient, fromDietitian] = (await messagesOf(a, c)).messages;
    const react = (user: TestUser, id: string, body: object) => request(app).put(`${chat}/messages/${id}/reaction`).set(user.auth).send(body);

    const own = await react(a, fromDietitian.id, { emoji: '👍' });
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('NOT_RECEIVER');
    expect((await react(d, fromDietitian.id, { emoji: '👍' })).status).toBe(404);
    expect((await react(c, crypto.randomUUID(), { emoji: '👍' })).status).toBe(404);
    expect((await react(c, fromDietitian.id, { emoji: 'far too long a reaction' })).status).toBe(400);

    const liked = await react(c, fromDietitian.id, { emoji: '👍' });
    expect(liked.status).toBe(200);
    expect(liked.body.data).toMatchObject({ id: fromDietitian.id, isMine: false, reaction: '👍' });
    expect((await react(c, fromDietitian.id, { emoji: '❤️' })).body.data.reaction).toBe('❤️');
    expect((await messagesOf(a, c)).messages[1]).toMatchObject({ isMine: true, reaction: '❤️' });

    // Taking it off: the app sends an empty string, and may send null or nothing at all.
    expect((await react(c, fromDietitian.id, { emoji: '' })).body.data.reaction).toBeNull();
    await react(a, fromClient.id, { emoji: '🙏' });
    expect((await react(a, fromClient.id, {})).body.data.reaction).toBeNull();
    await react(a, fromClient.id, { emoji: '🙏' });
    expect((await react(a, fromClient.id, { emoji: null })).body.data.reaction).toBeNull();
    expect((await stored(fromClient.id)).reaction).toBeNull();
  });

  it('gives a conversation a page at a time, oldest first', async () => {
    await request(app).post(`${chat}/${c.id}/messages`).set(a.auth).send({ body: 'Third' });
    const latest = await messagesOf(a, c, '?limit=2');
    expect(latest.messages.map(m => m.body)).toEqual(['Yes, with peanuts.', 'Third']);
    expect(latest.hasMore).toBe(true);
    const older = await messagesOf(a, c, `?limit=2&before=${encodeURIComponent(latest.messages[0].createdAt)}`);
    expect(older.messages.map(m => m.body)).toEqual(['Is poha fine for breakfast?']);
    expect(older.hasMore).toBe(false);
    expect((await request(app).get(`${chat}/${c.id}/messages?limit=500`).set(a.auth)).status).toBe(400);
    expect((await request(app).get(`${chat}/${c.id}/messages?before=whenever`).set(a.auth)).status).toBe(400);
  });

  it('stops at 300 messages a day', async () => {
    await sqlClient`insert into chat_messages (dietitian_id, client_id, sender_id, body, read_at) select ${a.id}::uuid, ${c.id}::uuid, ${c.id}::uuid, 'filler', now() from generate_series(1, 300)`;
    const res = await request(app).post(`${chat}/${a.id}/messages`).set(c.auth).send({ body: 'One more' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('TOO_MANY_MESSAGES');
    await sqlClient`delete from chat_messages where body = 'filler' and sender_id = ${c.id}::uuid`;
  });

  it('ends for both when the client leaves their dietitian', async () => {
    const dietitian = `${api}/dietitian`;
    expect((await request(app).get(`${dietitian}/clients/${c.id}`).set(a.auth)).status).toBe(200);
    const left = await request(app).delete(`${dietitian}/mine/${a.id}`).set(c.auth);
    expect(left.status).toBe(200);
    expect(left.body.data).toEqual({ isDietitian: false, dietitians: [] });

    for (const path of ['', '/day', '/progress', '/plans']) {
      expect((await request(app).get(`${dietitian}/clients/${c.id}${path}`).set(a.auth)).status).toBe(404);
    }
    expect((await request(app).get(`${dietitian}/clients`).set(a.auth)).body.data).toEqual([]);
    expect((await request(app).get(`${chat}/${c.id}/messages`).set(a.auth)).status).toBe(404);
    expect((await request(app).post(`${chat}/${a.id}/messages`).set(c.auth).send({ body: 'Still there?' })).status).toBe(404);
    expect((await request(app).get(`${chat}/threads`).set(a.auth)).body.data).toEqual([]);
    expect((await request(app).get(`${chat}/threads`).set(c.auth)).body.data).toEqual([]);
  });

  it('lets a dietitian remove a client, and keeps what was said in case they come back', async () => {
    const dietitian = `${api}/dietitian`;
    await sqlClient`insert into dietitian_clients (dietitian_id, client_id, status, accepted_at) values (${a.id}::uuid, ${c.id}::uuid, 'active', now())`;
    expect((await messagesOf(c, a)).messages.length).toBeGreaterThanOrEqual(3);
    expect((await request(app).delete(`${dietitian}/clients/${c.id}`).set(a.auth)).body.data).toEqual({ id: c.id });
    expect((await request(app).delete(`${dietitian}/clients/${c.id}`).set(a.auth)).status).toBe(404);
    expect((await request(app).get(`${dietitian}/me`).set(c.auth)).body.data.dietitians).toEqual([]);
  });
});

describe('water history', () => {
  it('keeps one total for a day older than a week, and every glass of a recent day', async () => {
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    for (const amountMl of [250, 250, 500]) {
      await sqlClient`insert into water_logs (user_id, amount_ml, log_date) values (${b.id}::uuid, ${amountMl}, ${day(20)}::date)`;
      await sqlClient`insert into water_logs (user_id, amount_ml, log_date) values (${b.id}::uuid, ${amountMl}, ${day(2)}::date)`;
    }
    expect(await compactOldWater()).toBeGreaterThanOrEqual(1);
    const old = (await request(app).get(`${api}/water`).query({ date: day(20) }).set(b.auth)).body.data;
    expect(old.totalMl).toBe(1000);
    expect(old.logs).toHaveLength(1);
    const recent = (await request(app).get(`${api}/water`).query({ date: day(2) }).set(b.auth)).body.data;
    expect(recent.totalMl).toBe(1000);
    expect(recent.logs).toHaveLength(3);
    // Running it again changes nothing.
    await compactOldWater();
    expect((await request(app).get(`${api}/water`).query({ date: day(20) }).set(b.auth)).body.data.logs).toHaveLength(1);
    await sqlClient`delete from water_logs where user_id = ${b.id}::uuid`;
  });
});

describe('usernames', () => {
  const check = async (user: TestUser, name: string) =>
    (await request(app).get(`${api}/profile/username/check`).query({ username: name }).set(user.auth)).body.data;
  const mine = `E2E_${Date.now().toString(36)}`;

  it('says why a name cannot be used, and offers ones that can', async () => {
    expect(await check(a, 'a b')).toMatchObject({ valid: false, available: false, reason: 'Use only letters, numbers and _ # @ -' });
    expect(await check(a, 'ab')).toMatchObject({ valid: false, available: false });
    const free = await check(a, mine);
    expect(free).toMatchObject({ username: mine, valid: true, available: true, reason: null, suggestions: [] });
  });

  it('gives a name to one person only, whatever the letter case', async () => {
    const set = await request(app).patch(`${api}/profile`).set(a.auth).send({ username: mine });
    expect(set.status).toBe(200);
    expect(set.body.data.username).toBe(mine);
    // Still free for its owner; taken for anyone else, in any letter case.
    expect(await check(a, mine.toUpperCase())).toMatchObject({ available: true });
    const forB = await check(b, mine.toLowerCase());
    expect(forB).toMatchObject({ valid: true, available: false, reason: 'That username is taken' });
    expect(forB.suggestions.length).toBeGreaterThan(0);
    for (const offered of forB.suggestions) expect(await check(b, offered)).toMatchObject({ available: true });

    const clash = await request(app).patch(`${api}/profile`).set(b.auth).send({ username: mine.toLowerCase() });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('USERNAME_TAKEN');
    expect((await request(app).patch(`${api}/profile`).set(b.auth).send({ username: 'no spaces allowed' })).status).toBe(400);
    expect((await request(app).patch(`${api}/profile`).set(b.auth).send({ username: forB.suggestions[0] })).status).toBe(200);
  });
});

describe('community', () => {
  const posts = `${api}/community/posts`;
  // A real 1x1 PNG: only pictures are accepted, since these files are public.
  const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const feed = async (user: TestUser, query = '') =>
    (await request(app).get(`${posts}?limit=50${query}`).set(user.auth)).body.data.posts as { id: string; [key: string]: unknown }[];
  const feedIds = async (user: TestUser, query = '') => (await feed(user, query)).map(p => p.id);
  let mealPostId: string;
  let reportPostId: string;

  it('needs a token', async () => {
    expect((await request(app).get(posts)).status).toBe(401);
  });

  it('shares a meal with a snapshot of what was eaten', async () => {
    const meal = await request(app).post(`${api}/meals`).set(a.auth).send({ mealType: 'lunch', inputMethod: 'manual', items: [roti, dal] });
    const res = await request(app).post(posts).set(a.auth).send({ kind: 'meal', message: '  Home lunch  ', imageBase64, mealId: meal.body.data.id });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      kind: 'meal',
      message: 'Home lunch',
      // Others see the username the author chose in the tests above.
      author: { id: a.id, name: expect.stringMatching(/^E2E_/) },
      meal: { mealType: 'lunch', caloriesKcal: 400, proteinG: 16, carbsG: 64, fatG: 8, items: ['Roti', 'Dal'] },
      logDate: null,
      likeCount: 0,
      likedByMe: false,
      isMine: true,
    });
    mealPostId = res.body.data.id;
    expect(res.body.data.imageUrl).toContain(`/community/${a.id}/${mealPostId}.png`);
    // The picture is public: it opens without a token.
    const picture = await fetch(res.body.data.imageUrl);
    expect(picture.status).toBe(200);
    expect(picture.headers.get('content-type')).toBe('image/png');
    // The snapshot stays as it was when the meal is deleted.
    await request(app).delete(`${api}/meals/${meal.body.data.id}`).set(a.auth);
    const kept = (await feed(a, '&mine=true')).find(p => p.id === mealPostId);
    expect(kept).toMatchObject({ meal: { items: ['Roti', 'Dal'] } });
  });

  it('shares a report for a day as a picture drawn by the server, with its data', async () => {
    // A day with nothing logged has nothing to share.
    expect((await request(app).post(posts).set(a.auth).send({ kind: 'report', logDate: '2026-10-02' })).status).toBe(400);
    const meal = await request(app)
      .post(`${api}/meals`)
      .set(a.auth)
      .send({ mealType: 'dinner', inputMethod: 'manual', logDate: '2026-10-02', items: [roti, dal] });
    const res = await request(app).post(posts).set(a.auth).send({ kind: 'report', logDate: '2026-10-02' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      kind: 'report',
      message: null,
      meal: null,
      imageUrl: expect.stringContaining('.png'),
      logDate: '2026-10-02',
      report: { date: '2026-10-02', totals: { caloriesKcal: 400 }, meals: [{ mealType: 'dinner', caloriesKcal: 400, foods: ['Roti', 'Dal'] }] },
    });
    expect(res.body.data.report.insights.motivation).toBeTruthy();
    reportPostId = res.body.data.id;
    // The shared report stays as it was when the meal is deleted.
    await request(app).delete(`${api}/meals/${meal.body.data.id}`).set(a.auth);
    const kept = (await feed(a, '&mine=true')).find(p => p.id === reportPostId);
    expect(kept).toMatchObject({ report: { meals: [{ foods: ['Roti', 'Dal'] }] } });
  });

  it('shares a run with what was tracked', async () => {
    const runId = crypto.randomUUID();
    const saved = await request(app)
      .post(`${api}/runs`)
      .set(a.auth)
      .send({
        id: runId,
        title: 'Evening walk',
        startedAt: new Date().toISOString(),
        logDate: new Date().toISOString().slice(0, 10),
        distanceM: 2400,
        durationS: 1500,
        caloriesKcal: 130,
        route: [{ lat: 28.6, lng: 77.2, t: 0, seg: 0 }],
        kind: 'walk',
      });
    expect(saved.status).toBe(201);
    const res = await request(app).post(posts).set(a.auth).send({ kind: 'run', imageBase64, runId });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      kind: 'run',
      meal: null,
      run: { kind: 'walk', title: 'Evening walk', distanceM: 2400, durationS: 1500, caloriesKcal: 130 },
      logDate: new Date().toISOString().slice(0, 10),
    });
    // Someone else's run cannot be posted.
    expect((await request(app).post(posts).set(b.auth).send({ kind: 'run', imageBase64, runId })).status).toBe(404);
    await request(app).delete(`${posts}/${res.body.data.id}`).set(a.auth);
  });

  it("rejects bad pictures, long messages and other users' meals", async () => {
    expect((await request(app).post(posts).set(a.auth).send({ kind: 'meal' })).status).toBe(400);
    const notAPicture = Buffer.from('<svg></svg>').toString('base64');
    expect((await request(app).post(posts).set(a.auth).send({ kind: 'meal', imageBase64: notAPicture })).status).toBe(400);
    expect((await request(app).post(posts).set(a.auth).send({ kind: 'meal', imageBase64, message: 'x'.repeat(201) })).status).toBe(400);
    const meal = await request(app).post(`${api}/meals`).set(a.auth).send({ mealType: 'snack', inputMethod: 'manual', items: [roti] });
    expect((await request(app).post(posts).set(b.auth).send({ kind: 'meal', imageBase64, mealId: meal.body.data.id })).status).toBe(404);
    await request(app).delete(`${api}/meals/${meal.body.data.id}`).set(a.auth);
  });

  it('shows the feed to everyone, newest first, a page at a time', async () => {
    const seen = await feed(b);
    const ids = seen.map(p => p.id);
    expect(ids.indexOf(reportPostId)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(reportPostId)).toBeLessThan(ids.indexOf(mealPostId));
    expect(seen.find(p => p.id === mealPostId)).toMatchObject({ isMine: false, author: { name: expect.stringMatching(/^E2E_/) } });

    const first = await request(app).get(`${posts}?mine=true&limit=1`).set(a.auth);
    expect(first.body.data.posts.map((p: { id: string }) => p.id)).toEqual([reportPostId]);
    expect(first.body.data.nextCursor).toBeTruthy();
    const second = await request(app).get(`${posts}?mine=true&limit=1&cursor=${first.body.data.nextCursor}`).set(a.auth);
    expect(second.body.data.posts.map((p: { id: string }) => p.id)).toEqual([mealPostId]);
    expect(second.body.data.nextCursor).toBeNull();

    expect(await feedIds(b, '&mine=true')).toEqual([]);
    expect((await request(app).get(`${posts}?cursor=garbage`).set(a.auth)).status).toBe(400);
    expect((await request(app).get(`${posts}?limit=51`).set(a.auth)).status).toBe(400);
  });

  it('likes and unlikes without counting twice', async () => {
    const like = `${posts}/${mealPostId}/like`;
    await request(app).put(like).set(b.auth);
    expect((await request(app).put(like).set(b.auth)).body.data).toMatchObject({ likeCount: 1, likedByMe: true });
    expect((await request(app).put(like).set(a.auth)).body.data).toMatchObject({ likeCount: 2, likedByMe: true });
    expect((await feed(b)).find(p => p.id === mealPostId)).toMatchObject({ likeCount: 2, likedByMe: true });
    await request(app).delete(like).set(b.auth);
    expect((await request(app).delete(like).set(b.auth)).body.data).toMatchObject({ likeCount: 1, likedByMe: false });
    expect((await request(app).put(`${posts}/${crypto.randomUUID()}/like`).set(b.auth)).status).toBe(404);
  });

  it('hides a reported post from the user who reported it', async () => {
    const report = `${posts}/${reportPostId}/report`;
    expect((await request(app).post(report).set(b.auth).send({ reason: 'spam' })).body.data).toEqual({ id: reportPostId });
    expect((await request(app).post(report).set(b.auth)).status).toBe(200);
    const forB = await feedIds(b);
    expect(forB).not.toContain(reportPostId);
    expect(forB).toContain(mealPostId);
    expect(await feedIds(a)).toContain(reportPostId);
    const own = await request(app).post(report).set(a.auth).send({});
    expect(own.status).toBe(400);
    expect(own.body.error.code).toBe('OWN_POST');
  });

  it('takes comments, which their writer or the post owner can remove', async () => {
    const comments = `${posts}/${mealPostId}/comments`;
    expect((await request(app).post(comments).set(b.auth).send({ body: '   ' })).status).toBe(400);
    expect((await request(app).post(comments).set(b.auth).send({ body: 'x'.repeat(301) })).status).toBe(400);
    const first = await request(app).post(comments).set(b.auth).send({ body: '  Looks great!  ' });
    expect(first.status).toBe(201);
    expect(first.body.data.commentCount).toBe(1);
    expect(first.body.data.comments[0]).toMatchObject({ body: 'Looks great!', isMine: true, canDelete: true, author: { id: b.id } });
    await request(app).post(comments).set(a.auth).send({ body: 'Thanks' });

    const forA = (await request(app).get(comments).set(a.auth)).body.data.comments;
    expect(forA.map((c: { body: string }) => c.body)).toEqual(['Looks great!', 'Thanks']);
    // The post is a's, so a can remove b's comment; b cannot remove a's.
    expect(forA[0]).toMatchObject({ isMine: false, canDelete: true });
    expect((await feed(b)).find(p => p.id === mealPostId)).toMatchObject({ commentCount: 2 });
    expect((await request(app).delete(`${comments}/${forA[1].id}`).set(b.auth)).status).toBe(404);
    const removed = await request(app).delete(`${comments}/${forA[0].id}`).set(a.auth);
    expect(removed.body.data).toMatchObject({ id: forA[0].id, commentCount: 1 });
    expect((await request(app).get(`${posts}/${a.id}/comments`).set(a.auth)).status).toBe(404);
  });

  it('hides posts by a suspended account', async () => {
    await request(app).post(`${api}/auth/account/suspend`).set(a.auth).send({});
    expect(await feedIds(b)).not.toContain(mealPostId);
    // Closing the account signed every device out, so it is restored from a new sign-in.
    const { user } = await userForVerifiedEmail((await sqlClient`select email from users where id = ${a.id}`)[0].email);
    a.auth = { Authorization: `Bearer ${(await createSession(user, 'dev', NO_META)).accessToken}` };
    expect((await request(app).post(`${api}/auth/account/reactivate`).set(a.auth)).status).toBe(200);
    expect(await feedIds(b)).toContain(mealPostId);
  });

  it('stops at 20 posts a day', async () => {
    await sqlClient`insert into community_posts (user_id, kind) select ${b.id}::uuid, 'report' from generate_series(1, 20)`;
    const res = await request(app).post(posts).set(b.auth).send({ kind: 'report', imageBase64 });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('TOO_MANY_POSTS');
    await sqlClient`delete from community_posts where user_id = ${b.id}::uuid`;
  });

  it('deletes only your own post, and its picture', async () => {
    expect((await request(app).delete(`${posts}/${mealPostId}`).set(b.auth)).status).toBe(404);
    expect((await request(app).delete(`${posts}/${mealPostId}`).set(a.auth)).body.data).toEqual({ id: mealPostId });
    expect((await request(app).delete(`${posts}/${reportPostId}`).set(a.auth)).status).toBe(200);
    expect(await feedIds(a, '&mine=true')).toEqual([]);
    const left = await supabaseAdmin.storage.from('community').list(a.id);
    expect(left.data).toEqual([]);
  });
});

describe('deleting an account (a suspension the user can undo)', () => {
  it('signs every device out at once', async () => {
    expect((await request(app).post(`${api}/auth/account/suspend`).set(b.auth).send({})).status).toBe(200);
    const after = await request(app).get(`${api}/profile`).set(b.auth);
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe('SESSION_ENDED');
  });

  it('keeps the account closed after signing in again, until it is restored', async () => {
    const { user } = await userForVerifiedEmail((await sqlClient`select email from users where id = ${b.id}`)[0].email);
    const session = await createSession(user, 'dev', NO_META);
    expect(session.user).toMatchObject({ status: 'suspended', canReactivate: true });
    const again = { Authorization: `Bearer ${session.accessToken}` };

    const blocked = await request(app).get(`${api}/profile`).set(again);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toMatchObject({ code: 'ACCOUNT_SUSPENDED', details: { canReactivate: true } });
    expect((await request(app).post(`${api}/auth/account/reactivate`).set(again)).status).toBe(200);
    expect((await request(app).get(`${api}/profile`).set(again)).status).toBe(200);
  });
});

describe('dietitian referral codes', () => {
  const referrals = `${api}/referrals`;
  let c: TestUser;
  let d: TestUser;
  let aEmail: string;
  let code: string;

  beforeAll(async () => {
    [c, d] = await Promise.all([makeUser('ref-c'), makeUser('ref-d')]);
    aEmail = (await sqlClient`select email from users where id = ${a.id}`)[0].email as string;
  });

  afterAll(async () => {
    await setDietitian(aEmail, false);
    await db.delete(users).where(inArray(users.id, [c, d].filter(Boolean).map(u => u.id)));
  });

  it('are only for dietitians', async () => {
    await setDietitian(aEmail, false);
    expect((await request(app).get(`${referrals}/mine`).set(a.auth)).status).toBe(403);
    expect((await request(app).get(`${referrals}/mine`)).status).toBe(401);
  });

  it('give a dietitian one code that stays the same', async () => {
    await setDietitian(aEmail, true, 'Dr. E2E');
    const first = (await request(app).get(`${referrals}/mine`).set(a.auth)).body.data;
    expect(first.code).toMatch(/^[A-Z]{2,6}-[A-Z2-9]{4}$/);
    expect((await request(app).get(`${referrals}/mine`).set(a.auth)).body.data.code).toBe(first.code);
    code = first.code;
  });

  it('show the client who the code belongs to, however it was typed, without linking anyone', async () => {
    const typed = code.toLowerCase().replace('-', ' ');
    const found = await request(app).get(`${referrals}/codes/${encodeURIComponent(typed)}`).set(c.auth);
    expect(found.status).toBe(200);
    expect(found.body.data).toMatchObject({ code, dietitian: { id: a.id }, alreadyLinked: false });
    expect((await request(app).get(`${api}/dietitian/me`).set(c.auth)).body.data.dietitians).toEqual([]);
  });

  it('turn away a wrong code, and the dietitian her own', async () => {
    const wrong = await request(app).get(`${referrals}/codes/NOBODY-2222`).set(c.auth);
    expect(wrong.status).toBe(404);
    expect(wrong.body.error.code).toBe('CODE_NOT_FOUND');
    expect((await request(app).post(`${referrals}/redeem`).set(a.auth).send({ code })).body.error.code).toBe('OWN_CODE');
  });

  it('link the client once they agree, and remember how they came', async () => {
    const used = await request(app).post(`${referrals}/redeem`).set(c.auth).send({ code, source: 'profile' });
    expect(used.status).toBe(200);
    expect(used.body.data).toMatchObject({ dietitian: { id: a.id }, alreadyLinked: false, me: { dietitians: [{ user: { id: a.id } }] } });
    expect((await request(app).get(`${api}/dietitian/clients`).set(a.auth)).body.data.map((x: { user: { id: string } }) => x.user.id)).toContain(c.id);

    // Using it again changes nothing.
    expect((await request(app).post(`${referrals}/redeem`).set(c.auth).send({ code })).body.data.alreadyLinked).toBe(true);
    const kept = await sqlClient`select code, source from dietitian_referrals where client_id = ${c.id}::uuid`;
    expect(kept).toEqual([{ code, source: 'profile' }]);
  });

  it('stop working once the dietitian makes a new one', async () => {
    const fresh = await request(app).post(`${referrals}/mine/rotate`).set(a.auth);
    expect(fresh.status).toBe(201);
    expect(fresh.body.data.code).not.toBe(code);
    const old = await request(app).post(`${referrals}/redeem`).set(d.auth).send({ code });
    expect(old.status).toBe(404);
    expect(old.body.error.code).toBe('CODE_RETIRED');
    expect((await request(app).post(`${referrals}/redeem`).set(d.auth).send({ code: fresh.body.data.code, source: 'link' })).status).toBe(200);
  });

  it('stop working when she is no longer a dietitian', async () => {
    const current = (await request(app).get(`${referrals}/mine`).set(a.auth)).body.data.code;
    await setDietitian(aEmail, false);
    expect((await request(app).get(`${referrals}/codes/${current}`).set(c.auth)).body.error.code).toBe('CODE_NOT_FOUND');
  });

  it('have a public page that says how to join', async () => {
    const page = await request(app).get(`/join/${code}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain(code);
    expect((await request(app).get('/join/x')).status).toBe(404);
  });
});
