// In-app stand-in for the API, used for features the server has not shipped yet
// (see EXPO_PUBLIC_MOCK). It follows docs/03-lld.md path for path, so switching a
// feature to the real server needs no screen changes. State is kept on the device.

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatMessage } from '../dietitianTypes';
import { ApiError } from '../errors';
import type {
  Person,
  AuthPayload,
  AuthUser,
  CommunityFeed,
  CommunityPost,
  ReportActivity,
  ReportRun,
  ReportSnapshot,
  CategoryCount,
  CommunityComment,
  DailyPicks,
  DailyReport,
  DayDashboard,
  ExerciseDay,
  ExerciseLog,
  Features,
  Run,
  Food,
  FoodRatingPage,
  FoodRatings,
  GoalProgress,
  Goal,
  GoalInput,
  Meal,
  MealInput,
  MealItem,
  MealPlan,
  MealPlanInput,
  MealSuggestion,
  MealType,
  Metric,
  NutrientKey,
  Nutrients,
  OnboardingInput,
  PlanItem,
  PlanToday,
  ProductCategory,
  Profile,
  ProgressDay,
  Settings,
  Trends,
  AllTrends,
  WaterDay,
  WeightLog,
} from '../types';
import { isGuest, isMocked } from '@/lib/config';
import { addDays, ageOn, fromYmd, today } from '@/lib/dates';
import { calculateTargets, scaleItem, sumNutrients, ZERO } from '@/lib/nutrition';
import { healthRating } from '@/lib/rating';
import { usernameProblem } from '@/lib/username';
import { CATEGORIES } from '@/lib/ratingView';
import { activityLabel, MANUAL_KEY, PHONE_STEPS_KEY, STEPS_KEY } from '@/lib/exercise';
import { fitRoute, KINDS } from '@/lib/run';
import { buildInsights } from './reportInsights';
import { SAMPLE_DAYS, SYSTEM_FOODS, TEMPLATE_PLANS } from './seed';

export const MOCK_OTP = '1234';

type Forward = (method: string, path: string, body?: unknown) => Promise<unknown>;
let forward: Forward | null = null;
/** Lets a mocked feature call a real one, without this module importing the API client. */
export const setMockForwarder = (fn: Forward) => {
  forward = fn;
};

interface Db {
  user: AuthUser | null;
  signedIn: boolean;
  profile: Profile | null;
  goals: Goal[];
  weights: WeightLog[];
  foods: Food[]; // the user's custom foods
  favorites: string[];
  meals: Meal[];
  plans: MealPlan[]; // the user's own plans
  activePlan: { planId: string; startDate: string } | null;
  planLogs: string[]; // "date:mealType" already logged from the plan
  water: WaterDay['logs'];
  exercise: ExerciseLog[];
  posts: CommunityPost[];
  /** What was written to the sample dietitian. */
  chat?: ChatMessage[];
  /** Posts this user has flagged; they stop showing. */
  hiddenPosts: string[];
  /** Comments by post id. */
  comments: Record<string, CommunityComment[]>;
  /** Each run with the activity it logged. */
  runs: (Run & { exerciseLogId: string })[];
  settings: Settings;
}

const DEFAULT_SETTINGS: Settings = {
  waterGoalMl: 2500,
  waterReminderEnabled: false,
  waterReminderIntervalMin: 90,
  waterReminderStart: '09:00:00',
  waterReminderEnd: '21:00:00',
  waterReminderStyle: 'notification',
  waterReminderSound: true,
  mealReminderEnabled: false,
  mealReminderStyle: 'notification',
  mealReminderSound: true,
  medicineReminderSound: true,
  mealTimes: { breakfast: '08:30', lunch: '13:00', snack: '17:00', dinner: '20:30' },
  dailyReportEmail: true,
  dailyReportPush: true,
  dailyReportTime: '21:00:00',
  reportFormat: 'image',
};

const STORAGE_KEY = 'af.mock.v1';

const empty = (): Db => ({
  user: null,
  signedIn: false,
  profile: null,
  goals: [],
  weights: [],
  foods: [],
  favorites: [],
  meals: [],
  plans: [],
  activePlan: null,
  planLogs: [],
  water: [],
  exercise: [],
  posts: [],
  hiddenPosts: [],
  comments: {},
  runs: [],
  settings: { ...DEFAULT_SETTINGS },
});

let db: Db | null = null;

async function load(): Promise<Db> {
  if (db) return db;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    db = raw ? { ...empty(), ...JSON.parse(raw) } : empty();
  } catch {
    db = empty();
  }
  return db!;
}

async function save() {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Storage full or unavailable: the mock keeps working from memory.
  }
}

export async function resetMockData() {
  db = empty();
  await AsyncStorage.removeItem(STORAGE_KEY);
}

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found');

// ───────────── helpers ─────────────

const allFoods = (d: Db) => [...d.foods, ...SYSTEM_FOODS];
const withFav = (d: Db, f: Food): Food => ({ ...f, isFavorite: d.favorites.includes(f.id), rating: healthRating(f) });
const allPlans = (d: Db) => [...d.plans, ...TEMPLATE_PLANS];

function foodToItem(f: Food, quantity = f.servingQty): MealItem {
  const base: MealItem = {
    foodId: f.id,
    name: f.name,
    quantity: f.servingQty,
    unit: f.servingUnit,
    grams: f.servingGrams,
    caloriesKcal: f.caloriesKcal,
    proteinG: f.proteinG,
    carbsG: f.carbsG,
    fatG: f.fatG,
    sugarG: f.sugarG,
    fiberG: f.fiberG,
    sodiumMg: f.sodiumMg,
  };
  return scaleItem(base, quantity);
}

function buildMeal(input: MealInput, id = uid(), loggedAt = new Date().toISOString()): Meal {
  const items = input.items.map(i => ({ ...i, id: i.id ?? uid() }));
  return {
    id,
    mealType: input.mealType,
    logDate: input.logDate ?? today(),
    loggedAt,
    inputMethod: input.inputMethod,
    title: input.title ?? null,
    photoPath: input.photoPath ?? null,
    isFavorite: false,
    totals: sumNutrients(items),
    items,
  };
}

function goalOn(d: Db, date: string): Goal | null {
  return (
    d.goals.find(g => g.effectiveFrom <= date && (g.effectiveTo === null || g.effectiveTo >= date)) ??
    // Days before the first goal are judged against the first goal rather than nothing.
    (d.goals.length ? d.goals[d.goals.length - 1] : null)
  );
}

/** The longest run of logged days in the demo data. */
function longestStreak(d: Db): number {
  const days = [...new Set(d.meals.map(m => m.logDate))].sort();
  let longest = 0;
  let run = 0;
  days.forEach((day, i) => {
    run = i > 0 && addDays(days[i - 1], 1) === day ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  return longest;
}

function streak(d: Db): number {
  const days = new Set(d.meals.map(m => m.logDate));
  let day = today();
  if (!days.has(day)) day = addDays(day, -1); // today not logged yet does not break the streak
  let n = 0;
  while (days.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

function dashboard(d: Db, date: string): DayDashboard {
  const meals = d.meals.filter(m => m.logDate === date).sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
  const totals = sumNutrients(meals.map(m => m.totals));
  const goal = goalOn(d, date);
  let targets: Nutrients | null = null;
  let remaining: Nutrients | null = null;
  if (goal) {
    targets = pickNutrients(goal);
    remaining = { ...ZERO };
    for (const k of Object.keys(ZERO) as NutrientKey[]) {
      remaining[k] = Math.round(((targets[k] ?? 0) - (totals[k] ?? 0)) * 10) / 10;
    }
  }
  const macroKcal = { protein: totals.proteinG * 4, carbs: totals.carbsG * 4, fat: totals.fatG * 9 };
  // Whole percentages that add up to 100, as the server rounds them.
  const macroExact = [macroKcal.protein, macroKcal.carbs, macroKcal.fat];
  const macroTotal = macroExact.reduce((s, v) => s + v, 0);
  const macroPct = macroExact.map(v => (macroTotal > 0 ? Math.floor((v / macroTotal) * 100) : 0));
  if (macroTotal > 0) {
    const order = [0, 1, 2].sort((a, b) => ((macroExact[b] / macroTotal) * 100 - macroPct[b]) - ((macroExact[a] / macroTotal) * 100 - macroPct[a]));
    for (let left = 100 - macroPct[0] - macroPct[1] - macroPct[2], i = 0; left > 0; left--, i++) macroPct[order[i]] += 1;
  }
  const split = (grams: number, at: 0 | 1 | 2) => ({ grams, kcal: Math.round(macroExact[at]), percent: macroPct[at] });
  const water = waterDay(d, date);
  const exercise = exerciseDay(d, date);
  // Calories burned are added back to what is left to eat.
  if (remaining) remaining.caloriesKcal = Math.round((remaining.caloriesKcal + exercise.burnedKcal) * 10) / 10;
  return {
    date,
    totals,
    targets,
    remaining,
    exercise: { burnedKcal: exercise.burnedKcal, minutes: exercise.minutes, steps: exercise.steps },
    meals,
    streak: streak(d),
    longestStreak: longestStreak(d),
    macroSplit: {
      protein: split(totals.proteinG, 0),
      carbs: split(totals.carbsG, 1),
      fat: split(totals.fatG, 2),
    },
    byMealType: (['breakfast', 'lunch', 'dinner', 'snack'] as const).map(mealType => ({
      mealType,
      totals: sumNutrients(meals.filter(m => m.mealType === mealType).map(m => m.totals)),
    })),
    water: { totalMl: water.totalMl, goalMl: water.goalMl, goalMet: water.goalMet },
  };
}

function waterDay(d: Db, date: string): WaterDay {
  const logs = d.water.filter(w => w.logDate === date).sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
  const totalMl = logs.reduce((sum, w) => sum + w.amountMl, 0);
  const goalMl = d.settings.waterGoalMl;
  return { date, totalMl, goalMl, remainingMl: Math.max(0, goalMl - totalMl), goalMet: totalMl >= goalMl, logs };
}

function exerciseDay(d: Db, date: string): ExerciseDay {
  const logs = d.exercise.filter(e => e.logDate === date).sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
  return {
    date,
    burnedKcal: Math.round(logs.reduce((sum, e) => sum + e.caloriesKcal, 0) * 10) / 10,
    minutes: logs.reduce((sum, e) => sum + (e.durationMin ?? 0), 0),
    steps: logs.reduce((sum, e) => sum + (e.steps ?? 0), 0),
    logs,
  };
}

/** Within 10% of the calorie target, after taking off what was burned, counts as a day on goal. */
function progressDay(d: Db, date: string): ProgressDay {
  const totals = sumNutrients(d.meals.filter(m => m.logDate === date).map(m => m.totals));
  const goal = goalOn(d, date);
  const logged = totals.caloriesKcal > 0;
  const burnedKcal = exerciseDay(d, date).burnedKcal;
  const caloriesMet =
    logged && !!goal && Math.abs(totals.caloriesKcal - burnedKcal - goal.caloriesKcal) <= goal.caloriesKcal * 0.1;
  const water = waterDay(d, date);
  return {
    date,
    logged,
    caloriesKcal: totals.caloriesKcal,
    caloriesTarget: goal?.caloriesKcal ?? null,
    caloriesMet,
    proteinG: totals.proteinG,
    proteinTarget: goal?.proteinG ?? null,
    proteinMet: logged && !!goal && totals.proteinG >= goal.proteinG * 0.9,
    waterMl: water.totalMl,
    waterMet: water.goalMet,
    burnedKcal,
    goalMet: caloriesMet,
  };
}

/** Length of the run of days passing `test` that ends at the last day (today may still be open). */
function runLength(days: ProgressDay[], test: (p: ProgressDay) => boolean): number {
  let i = days.length - 1;
  if (i >= 0 && days[i].date === today() && !test(days[i])) i--;
  let n = 0;
  for (; i >= 0 && test(days[i]); i--) n++;
  return n;
}

function pickNutrients(n: Nutrients): Nutrients {
  return {
    caloriesKcal: n.caloriesKcal,
    proteinG: n.proteinG,
    carbsG: n.carbsG,
    fatG: n.fatG,
    sugarG: n.sugarG ?? null,
    fiberG: n.fiberG ?? null,
    sodiumMg: n.sodiumMg ?? null,
  };
}

const METRIC_KEY: Record<Metric, NutrientKey> = {
  calories: 'caloriesKcal',
  protein: 'proteinG',
  carbs: 'carbsG',
  fat: 'fatG',
  sugar: 'sugarG',
  fiber: 'fiberG',
  sodium: 'sodiumMg',
};

function latestWeight(d: Db): number | null {
  if (!d.weights.length) return null;
  return [...d.weights].sort((a, b) => b.loggedOn.localeCompare(a.loggedOn))[0].weightKg;
}

function targetsFor(d: Db, g: GoalInput, weightKg?: number): Nutrients {
  const p = d.profile;
  const w = weightKg ?? latestWeight(d);
  if (!p?.sex || !p.dateOfBirth || !p.heightCm || !p.activityLevel || !w) {
    throw new ApiError(409, 'CONFLICT', 'Finish your profile before setting a goal');
  }
  return calculateTargets({
    sex: p.sex,
    age: ageOn(p.dateOfBirth),
    heightCm: p.heightCm,
    weightKg: w,
    activityLevel: p.activityLevel,
    goalType: g.goalType,
    weeklyPaceKg: g.goalType === 'maintain' ? 0 : (g.weeklyPaceKg ?? 0.5),
  });
}

function setGoal(d: Db, input: GoalInput, weightKg?: number): Goal {
  const calculated = targetsFor(d, input, weightKg);
  const isCustom = input.caloriesKcal != null;
  const t = today();
  for (const g of d.goals) if (g.effectiveTo === null) g.effectiveTo = addDays(t, -1);
  // A goal replaced on the day it was created never applied to a full day.
  d.goals = d.goals.filter(g => g.effectiveTo === null || g.effectiveTo >= g.effectiveFrom);
  const goal: Goal = {
    id: uid(),
    goalType: input.goalType,
    targetWeightKg: input.targetWeightKg ?? null,
    weeklyPaceKg: input.goalType === 'maintain' ? null : (input.weeklyPaceKg ?? 0.5),
    isCustom,
    effectiveFrom: t,
    effectiveTo: null,
    caloriesKcal: input.caloriesKcal ?? calculated.caloriesKcal,
    proteinG: input.proteinG ?? calculated.proteinG,
    carbsG: input.carbsG ?? calculated.carbsG,
    fatG: input.fatG ?? calculated.fatG,
    sugarG: input.sugarG ?? calculated.sugarG,
    fiberG: input.fiberG ?? calculated.fiberG,
    sodiumMg: input.sodiumMg ?? calculated.sodiumMg,
  };
  d.goals.unshift(goal);
  return goal;
}

/** Two weeks of sample history so the charts have something to show in demo mode. */
function seedHistory(d: Db, startWeightKg: number) {
  const foodByName = (name: string) => SYSTEM_FOODS.find(f => f.name === name)!;
  const types: MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];
  const hours: Record<MealType, number> = { breakfast: 8, lunch: 13, snack: 17, dinner: 20 };
  for (let back = 13; back >= 1; back--) {
    const date = addDays(today(), -back);
    types.forEach((mealType, ti) => {
      if (mealType === 'snack' && back % 3 === 0) return;
      const options = SAMPLE_DAYS[mealType];
      const pick = options[(back + ti) % options.length];
      const at = fromYmd(date);
      at.setHours(hours[mealType], (back * 7) % 60);
      d.meals.push(
        buildMeal(
          { mealType, logDate: date, inputMethod: 'manual', items: pick.map(([n, q]) => foodToItem(foodByName(n), q)) },
          uid(),
          at.toISOString(),
        ),
      );
    });
  }
  for (let back = 13; back >= 1; back--) {
    const date = addDays(today(), -back);
    const glasses = 6 + ((back * 5) % 6); // 1.5 to 2.75 litres
    for (let g = 0; g < glasses; g++) {
      const at = fromYmd(date);
      at.setHours(8 + g, 15);
      d.water.push({ id: uid(), amountMl: 250, logDate: date, loggedAt: at.toISOString() });
    }
  }
  for (const [back, delta] of [[13, 1.4], [10, 1.1], [7, 0.8], [4, 0.3]] as const) {
    d.weights.push({
      id: uid(),
      weightKg: Math.round((startWeightKg + delta) * 10) / 10,
      loggedOn: addDays(today(), -back),
      remarks: null,
    });
  }
}

// ───────────── AI stand-in ─────────────

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, couple: 2,
};

function parseMealText(text: string): MealItem[] {
  const chunks = text
    .toLowerCase()
    .split(/,|\n|\+|&|\band\b|\bwith\b/)
    .map(s => s.trim())
    .filter(Boolean);

  return chunks.map(chunk => {
    let quantity = 1;
    const num = chunk.match(/(\d+(?:[.,]\d+)?)/);
    if (num) quantity = Number(num[1].replace(',', '.'));
    else {
      const word = chunk.split(/\s+/).find(w => w in NUMBER_WORDS);
      if (word) quantity = NUMBER_WORDS[word];
    }
    if (!(quantity > 0) || quantity > 50) quantity = 1;

    const words = chunk.split(/[^a-z]+/).map(w => w.replace(/(es|s)$/, ''));
    let best: Food | null = null;
    let bestScore = 0;
    for (const food of SYSTEM_FOODS) {
      const tokens = food.name.toLowerCase().split(' ');
      const hits = tokens.filter(t => words.some(w => w.length > 2 && (t.startsWith(w) || w.startsWith(t)))).length;
      const score = hits / tokens.length + hits * 0.01;
      if (hits > 0 && score > bestScore) {
        best = food;
        bestScore = score;
      }
    }

    if (best) return { ...foodToItem(best, quantity), foodId: null, confidence: bestScore >= 1 ? 0.9 : 0.65 };

    const name = chunk.replace(/^[\d.,\s]+/, '').replace(/^(a|an|of|some)\s+/, '');
    return scaleItem(
      {
        name: name.charAt(0).toUpperCase() + name.slice(1) || 'Food',
        quantity: 1,
        unit: 'serving',
        grams: 150,
        caloriesKcal: 180,
        proteinG: 6,
        carbsG: 22,
        fatG: 7,
        sugarG: 3,
        fiberG: 2,
        sodiumMg: 200,
        confidence: 0.35,
      },
      quantity,
    );
  });
}

function sampleImageItems(): MealItem[] {
  const pick = (name: string, q: number, confidence: number): MealItem => ({
    ...foodToItem(SYSTEM_FOODS.find(f => f.name === name)!, q),
    foodId: null,
    confidence,
  });
  return [pick('Steamed rice', 1, 0.86), pick('Dal tadka', 1, 0.78), pick('Mixed vegetable sabzi', 1, 0.52)];
}

// ───────────── auth ─────────────

function session(user: AuthUser): AuthPayload {
  return {
    accessToken: `mock-access-${uid()}`,
    refreshToken: `mock-refresh-${uid()}`,
    tokenType: 'bearer',
    expiresIn: 3600,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    user,
  };
}

function currentUser(d: Db): AuthUser {
  if (!d.user) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  return { ...d.user, onboardingCompleted: !!d.profile?.onboardingCompletedAt };
}

function login(d: Db, target: { email?: string; phone?: string }): AuthPayload {
  const sameAccount = d.user && (d.user.email ?? null) === (target.email ?? null) && (d.user.phone ?? null) === (target.phone ?? null);
  if (!sameAccount) {
    // One account per device in the mock: a different identity starts fresh.
    const fresh = empty();
    Object.assign(d, fresh);
    d.user = {
      id: uid(),
      email: target.email ?? null,
      phone: target.phone ?? null,
      status: 'active',
      canReactivate: false,
      onboardingCompleted: false,
    };
  }
  d.signedIn = true;
  return session(currentUser(d));
}

// ───────────── router ─────────────

type Handler = (ctx: { d: Db; body: any; query: URLSearchParams; params: string[] }) => unknown | Promise<unknown>;

const routes: [string, RegExp, Handler][] = [];
const on = (method: string, pattern: string, handler: Handler) =>
  routes.push([method, new RegExp(`^${pattern.replace(/:id/g, '([^/]+)')}$`), handler]);

// auth
on('GET', '/auth/methods', () => ({ methods: ['google', 'email', 'phone'] }));
on('POST', '/auth/otp/send', ({ body }) => ({ sent: true, channel: body.channel, resendAfterSec: 30, expiresInSec: 600 }));
on('POST', '/auth/identity/otp/send', ({ body }) => ({ sent: true, channel: body.channel, resendAfterSec: 30, expiresInSec: 600 }));
on('POST', '/auth/identity/otp/verify', ({ d, body }) => {
  if (body.token !== MOCK_OTP) throw new ApiError(401, 'INVALID_OTP', 'That code is incorrect or has expired');
  d.user = { ...currentUser(d), ...(body.channel === 'email' ? { email: body.email } : { phone: body.phone }) };
  return { added: true, channel: body.channel };
});
on('POST', '/auth/otp/verify', ({ d, body }) => {
  if (body.token !== MOCK_OTP) throw new ApiError(401, 'INVALID_OTP', 'That code is incorrect or has expired');
  return login(d, body.channel === 'email' ? { email: body.email } : { phone: body.phone });
});
on('POST', '/auth/google', ({ d }) => login(d, { email: 'demo@getfit360.app' }));
on('POST', '/auth/refresh', ({ d }) => session(currentUser(d)));
on('POST', '/auth/apple', ({ d }) => login(d, { email: 'demo@getfit360.app' }));
on('GET', '/auth/sessions', () => [
  { id: 'this', current: true, method: 'email', platform: 'android', deviceModel: 'This phone', appVersion: '1.0.0', signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString() },
]);
on('POST', '/auth/sessions/revoke-others', () => ({ signedOut: 0 }));
on('POST', '/auth/logout', ({ d }) => {
  d.signedIn = false;
  return { loggedOut: true };
});
on('GET', '/auth/me', ({ d }) => ({ user: currentUser(d), profile: d.profile }));
on('POST', '/auth/account/suspend', ({ d }) => {
  d.user = { ...currentUser(d), status: 'suspended', canReactivate: true };
  d.signedIn = false;
  return { status: 'suspended' };
});
on('POST', '/auth/account/reactivate', ({ d }) => {
  d.user = { ...currentUser(d), status: 'active', canReactivate: false };
  return { status: 'active' };
});

// profile
on('GET', '/profile', ({ d }) => d.profile);
on('GET', '/profile/username/check', ({ query }) => {
  const username = (query.get('username') ?? '').trim();
  const reason = usernameProblem(username);
  return { username, valid: reason === null, available: reason === null, reason, suggestions: [] };
});
on('PATCH', '/profile', ({ d, body }) => {
  if (!d.profile) throw notFound();
  d.profile = { ...d.profile, ...body };
  return d.profile;
});
on('POST', '/profile/onboarding', ({ d, body }) => {
  const input = body as OnboardingInput;
  const now = new Date().toISOString();
  d.profile = {
    firstName: null,
    lastName: null,
    username: input.username ?? null,
    dateOfBirth: input.dateOfBirth,
    sex: input.sex,
    heightCm: input.heightCm,
    activityLevel: input.activityLevel,
    dietPreference: input.dietPreference,
    unitSystem: input.unitSystem,
    timezone: input.timezone,
    avatarPath: null,
    onboardingCompletedAt: now,
    createdAt: d.profile?.createdAt ?? now,
  };
  d.weights = [{ id: uid(), weightKg: input.weightKg, loggedOn: today(), remarks: null }];
  d.goals = [];
  const goal = setGoal(d, input.goal, input.weightKg);
  if (input.waterGoalMl) d.settings.waterGoalMl = input.waterGoalMl;
  if (!d.meals.length) seedHistory(d, input.weightKg);
  return { profile: d.profile, goal, settings: d.settings };
});

// goals
on('GET', '/goals/current', ({ d }) => d.goals.find(g => g.effectiveTo === null) ?? null);
on('GET', '/goals', ({ d }) => d.goals);
on('POST', '/goals', ({ d, body }) => setGoal(d, body));
on('POST', '/goals/calculate', ({ d, body }) => targetsFor(d, body));
on('GET', '/goals/progress', ({ d, query }): GoalProgress => {
  const to = query.get('to') ?? today();
  const from = query.get('from') ?? `${to.slice(0, 8)}01`;
  const days: ProgressDay[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) days.push(progressDay(d, date));
  const logged = days.filter(p => p.logged);
  let best = 0;
  let run = 0;
  for (const p of days) {
    run = p.logged ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return {
    from,
    to,
    waterGoalMl: d.settings.waterGoalMl,
    summary: {
      days: days.length,
      daysLogged: logged.length,
      daysGoalMet: days.filter(p => p.goalMet).length,
      daysCaloriesMet: days.filter(p => p.caloriesMet).length,
      daysProteinMet: days.filter(p => p.proteinMet).length,
      daysWaterMet: days.filter(p => p.waterMet).length,
      averageCaloriesKcal: logged.length ? Math.round(logged.reduce((sum, p) => sum + p.caloriesKcal, 0) / logged.length) : 0,
      loggingStreak: { current: streak(d), best: Math.max(best, streak(d)) },
      goalStreak: { current: runLength(days, p => p.goalMet), best: runLength(days, p => p.goalMet) },
      waterStreak: { current: runLength(days, p => p.waterMet), best: runLength(days, p => p.waterMet) },
    },
    days,
  };
});

// foods
on('GET', '/foods', ({ d, query }) => {
  const q = (query.get('search') ?? '').trim().toLowerCase();
  const list = allFoods(d).filter(f => !q || f.name.toLowerCase().includes(q) || (f.brand ?? '').toLowerCase().includes(q));
  return list.slice(0, 40).map(f => withFav(d, f));
});
on('GET', '/foods/recent', ({ d }) => {
  const seen = new Set<string>();
  const out: Food[] = [];
  const foods = allFoods(d);
  for (const meal of [...d.meals].sort((a, b) => b.loggedAt.localeCompare(a.loggedAt))) {
    for (const item of meal.items) {
      const food = foods.find(f => f.id === item.foodId) ?? foods.find(f => f.name === item.name);
      if (food && !seen.has(food.id)) {
        seen.add(food.id);
        out.push(withFav(d, food));
      }
    }
    if (out.length >= 12) break;
  }
  return out;
});
on('GET', '/foods/ratings', ({ d, query }): FoodRatings => {
  const q = (query.get('search') ?? '').trim().toLowerCase();
  const direction = query.get('order') === 'worst' ? 1 : -1;
  const offset = Number(query.get('offset') ?? 0);
  const limit = Number(query.get('limit') ?? 50);
  const kind = query.get('kind') ?? 'all';
  const category = query.get('category');
  const ranked = allFoods(d)
    .filter(f => kind === 'all' || (kind === 'packaged') === !!f.barcode)
    .filter(f => !category || f.category === category)
    .filter(f => !q || f.name.toLowerCase().includes(q) || (f.brand ?? '').toLowerCase().includes(q))
    .map(f => withFav(d, f))
    .filter(f => f.rating)
    .sort((a, b) => direction * (a.rating!.score - b.rating!.score) || a.name.localeCompare(b.name));
  return { total: ranked.length, foods: ranked.slice(offset, offset + limit) };
});
on('GET', '/foods/categories', (): CategoryCount[] => {
  const counts = new Map<ProductCategory, number>();
  for (const f of SYSTEM_FOODS) {
    if (f.category && healthRating(f)) counts.set(f.category, (counts.get(f.category) ?? 0) + 1);
  }
  // In the server's order of shelves.
  return (Object.keys(CATEGORIES) as ProductCategory[])
    .filter(category => counts.has(category))
    .map(category => ({ category, count: counts.get(category)! }));
});
on('GET', '/foods/:id/rating', ({ d, params }): FoodRatingPage => {
  const found = allFoods(d).find(f => f.id === params[0]);
  if (!found) throw notFound();
  const food = withFav(d, found);
  const shelf = food.category
    ? SYSTEM_FOODS.filter(f => f.category === food.category && f.id !== food.id)
        .map(f => withFav(d, f))
        .filter(f => f.rating)
    : [];
  const alternatives = shelf
    .filter(f => f.rating!.score > (food.rating?.score ?? -1))
    .sort((a, b) => b.rating!.score - a.rating!.score)
    .slice(0, 8);
  return {
    food,
    alternatives,
    categoryCount: shelf.length + (food.category ? 1 : 0),
    isCategoryBest: !!food.rating && shelf.length > 0 && alternatives.length === 0,
  };
});
on('GET', '/foods/ideas', ({ d, query }) => {
  const mealType = query.get('mealType') as MealType;
  const allowed: Record<string, string[]> = { vegan: ['vegan'], veg: ['vegan', 'veg'], egg: ['vegan', 'veg', 'egg'] };
  const diet = allowed[query.get('diet') ?? ''];
  return allFoods(d)
    .map(f => withFav(d, f))
    .filter(f => f.mealTypes?.includes(mealType) && (f.rating?.stars ?? 0) >= 4)
    .filter(f => query.get('easy') !== 'true' || f.isEasy)
    .filter(f => !diet || (!!f.dietType && diet.includes(f.dietType)))
    .sort((a, b) => b.rating!.score - a.rating!.score || b.proteinG - a.proteinG);
});
on('GET', '/foods/barcode/:id', ({ d, params }) => {
  // The demo knows a handful of products; any other barcode is "not found", as on the server.
  const food = allFoods(d).find(f => f.barcode === params[0]);
  if (!food) throw new ApiError(404, 'NOT_FOUND', 'This product is not in the product database yet');
  return withFav(d, food);
});
// The demo has no team to email: the request is simply acknowledged.
on('POST', '/foods/requests', () => ({ requested: true }));
// The demo has no admin: every day gets an automatic pick, the same one all day.
on('GET', '/picks/today', ({ d, query }): DailyPicks => {
  const date = query.get('date') ?? today();
  const dayNumber = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  const rated = SYSTEM_FOODS.map(f => withFav(d, f)).filter(f => f.rating);
  const pick = (pool: Food[]) => (pool.length ? { food: pool[dayNumber % pool.length], note: null, scheduled: false } : null);
  return {
    date,
    meal: pick(rated.filter(f => f.mealTypes?.length && f.rating!.stars >= 4)),
    product: pick(rated.filter(f => f.barcode && f.rating!.score >= 3)),
  };
});
on('GET', '/picks/features', (): Features => ({ meal_of_the_day: true, product_of_the_day: true, food_ratings: true, meal_ideas: true }));
on('GET', '/foods/favorites', ({ d }) => allFoods(d).filter(f => d.favorites.includes(f.id)).map(f => withFav(d, f)));
on('POST', '/foods', ({ d, body }) => {
  const food: Food = { ...body, id: uid(), source: 'user' };
  d.foods.unshift(food);
  return withFav(d, food);
});
on('GET', '/foods/:id', ({ d, params }) => {
  const food = allFoods(d).find(f => f.id === params[0]);
  if (!food) throw notFound();
  return withFav(d, food);
});
on('PATCH', '/foods/:id', ({ d, body, params }) => {
  const i = d.foods.findIndex(f => f.id === params[0]);
  if (i < 0) throw notFound();
  d.foods[i] = { ...d.foods[i], ...body };
  return withFav(d, d.foods[i]);
});
on('DELETE', '/foods/:id', ({ d, params }) => {
  d.foods = d.foods.filter(f => f.id !== params[0]);
  d.favorites = d.favorites.filter(id => id !== params[0]);
  return { deleted: true };
});
on('PUT', '/foods/:id/favorite', ({ d, params }) => {
  if (!d.favorites.includes(params[0])) d.favorites.push(params[0]);
  return { isFavorite: true };
});
on('DELETE', '/foods/:id/favorite', ({ d, params }) => {
  d.favorites = d.favorites.filter(id => id !== params[0]);
  return { isFavorite: false };
});

// ai + uploads
on('POST', '/uploads/meal-photo', () => ({ uploadUrl: 'mock://upload', path: `mock/${uid()}.jpg`, contentType: 'image/jpeg' }));
on('GET', '/ai/status', () => ({ available: true }));
// The demo cannot hear: whatever was said becomes the same meal. It has no spoken answer.
on('POST', '/ai/speech/transcribe', () => ({ text: '2 rotis, dal and a bowl of rice', language: 'en-IN' }));
on('POST', '/ai/speech/dictate', () => ({ text: 'Can I have 2 rotis instead of rice at night?', language: 'en-IN' }));
on('POST', '/ai/analyze', async ({ body }) => {
  await wait(1100);
  const items = body.type === 'image' ? sampleImageItems() : parseMealText(String(body.text ?? ''));
  // The demo cannot look at a photo, so it never reports a menu.
  return { analysisId: uid(), provider: 'mock', kind: 'meal', items, notes: items.length ? null : 'No food found in that description.' };
});
on('POST', '/ai/foods/match', () => ({ names: [] }));
on('POST', '/ai/foods/estimate', async ({ d, body }) => {
  await wait(900);
  const name = String(body.name ?? '').trim();
  const known = allFoods(d).find(f => f.name.toLowerCase() === name.toLowerCase());
  if (known) return withFav(d, known);
  // The demo cannot look anything up: every new food gets the same middling numbers.
  const food: Food = {
    id: uid(),
    source: 'system',
    name: name.charAt(0).toUpperCase() + name.slice(1),
    brand: null,
    servingQty: 1,
    servingUnit: 'serving',
    servingGrams: 200,
    caloriesKcal: 320,
    proteinG: 10,
    carbsG: 42,
    fatG: 12,
    saturatedFatG: 4,
    sugarG: 5,
    fiberG: 5,
    sodiumMg: 520,
    isBeverage: false,
    fruitVegPct: 20,
  };
  d.foods.unshift(food);
  return withFav(d, food);
});
on('POST', '/ai/recommendations/meals', async ({ d, body }) => {
  await wait(900);
  const mealType: MealType = body.mealType ?? 'lunch';
  const left = dashboard(d, today()).remaining;
  const reasons = [
    left && left.proteinG > 30 ? 'High in protein, which you are short on today.' : 'A balanced plate that fits your day.',
    left ? `Fits in your ${Math.max(0, Math.round(left.caloriesKcal))} kcal left.` : 'A lighter option.',
    'Close to what you usually eat.',
  ];
  const food = (name: string) => SYSTEM_FOODS.find(f => f.name === name)!;
  const options = SAMPLE_DAYS[mealType];
  const suggestions: MealSuggestion[] = Array.from({ length: Math.min(body.count ?? 3, options.length) }, (_, i) => {
    const items = options[i].map(([n, q]) => ({ ...foodToItem(food(n), q), foodId: null }));
    return { title: items.map(it => it.name).join(' + '), mealType, reason: reasons[i % reasons.length], items };
  });
  return { analysisId: uid(), provider: 'mock', remaining: 24, suggestions };
});

// meals
on('GET', '/meals', ({ d, query }) => {
  const date = query.get('date') ?? today();
  return d.meals.filter(m => m.logDate === date).sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
});
on('GET', '/meals/recent', ({ d }) => {
  const seen = new Set<string>();
  return [...d.meals]
    .sort((a, b) => b.loggedAt.localeCompare(a.loggedAt))
    .filter(m => {
      const key = m.items.map(i => `${i.name}x${i.quantity}`).join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
});
on('POST', '/meals', ({ d, body }) => {
  const meal = buildMeal(body);
  d.meals.push(meal);
  return meal;
});
on('GET', '/meals/favorites', ({ d }) =>
  d.meals.filter(m => m.isFavorite).sort((a, b) => b.loggedAt.localeCompare(a.loggedAt)).slice(0, 12),
);
on('PUT', '/meals/:id/favorite', ({ d, params }) => {
  const meal = d.meals.find(m => m.id === params[0]);
  if (!meal) throw notFound();
  meal.isFavorite = true;
  return { isFavorite: true };
});
on('DELETE', '/meals/:id/favorite', ({ d, params }) => {
  const meal = d.meals.find(m => m.id === params[0]);
  if (!meal) throw notFound();
  meal.isFavorite = false;
  return { isFavorite: false };
});
on('GET', '/meals/:id', ({ d, params }) => {
  const meal = d.meals.find(m => m.id === params[0]);
  if (!meal) throw notFound();
  return meal;
});
on('PATCH', '/meals/:id', ({ d, body, params }) => {
  const i = d.meals.findIndex(m => m.id === params[0]);
  if (i < 0) throw notFound();
  const old = d.meals[i];
  d.meals[i] = buildMeal(
    {
      mealType: body.mealType ?? old.mealType,
      logDate: body.logDate ?? old.logDate,
      inputMethod: old.inputMethod,
      title: body.title !== undefined ? body.title : old.title,
      items: body.items ?? old.items,
    },
    old.id,
    old.loggedAt,
  );
  d.meals[i].isFavorite = old.isFavorite;
  d.meals[i].photoPath = body.photoPath ?? old.photoPath;
  return d.meals[i];
});
on('DELETE', '/meals/:id', ({ d, params }) => {
  d.meals = d.meals.filter(m => m.id !== params[0]);
  return { deleted: true };
});
on('POST', '/meals/:id/relog', ({ d, body, params }) => {
  const src = d.meals.find(m => m.id === params[0]);
  if (!src) throw notFound();
  const meal = buildMeal({
    mealType: body?.mealType ?? src.mealType,
    logDate: body?.logDate,
    inputMethod: 'manual',
    title: src.title,
    items: src.items.map(({ id: _id, ...rest }) => rest),
  });
  d.meals.push(meal);
  return meal;
});

// meal plans
const planSummary = (d: Db, p: MealPlan): MealPlan => ({ ...p, isActive: d.activePlan?.planId === p.id });

function planToday(d: Db, date: string): PlanToday {
  const plan = d.activePlan && allPlans(d).find(p => p.id === d.activePlan!.planId);
  if (!plan || !d.activePlan) return { plan: null, dayIndex: null, meals: [] };
  const elapsed = Math.round((fromYmd(date).getTime() - fromYmd(d.activePlan.startDate).getTime()) / 86400000);
  const dayIndex = (((elapsed % plan.durationDays) + plan.durationDays) % plan.durationDays) + 1;
  const order: MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];
  const meals = order
    .map(mealType => ({
      mealType,
      items: (plan.items ?? []).filter(i => i.dayIndex === dayIndex && i.mealType === mealType),
      logged: d.planLogs.includes(`${date}:${mealType}`),
    }))
    .filter(m => m.items.length > 0);
  return { plan: { id: plan.id, name: plan.name }, dayIndex, meals };
}

on('GET', '/meal-plans', ({ d }) => allPlans(d).map(p => planSummary(d, p)));
on('GET', '/meal-plans/active/today', ({ d }) => planToday(d, today()));
on('POST', '/meal-plans', ({ d, body }) => {
  const input = body as MealPlanInput;
  const plan: MealPlan = {
    id: uid(),
    name: input.name,
    description: input.description ?? null,
    isTemplate: false,
    durationDays: input.durationDays,
    isActive: false,
    items: input.items.map(i => ({ ...i, id: uid() })),
  };
  d.plans.unshift(plan);
  return plan;
});
on('POST', '/meal-plans/items/log', ({ d, body }) => {
  const date: string = body.logDate ?? today();
  const mealType: MealType = body.mealType;
  const entry = planToday(d, date).meals.find(m => m.mealType === mealType);
  if (!entry) throw notFound();
  const input: MealInput = {
    mealType,
    logDate: date,
    inputMethod: 'meal_plan',
    items: entry.items.map(({ id: _id, dayIndex: _d, mealType: _m, ...rest }: PlanItem) => rest),
  };
  d.planLogs.push(`${date}:${mealType}`);
  if (!isMocked('meals') && forward) {
    // Plans are mocked but the diary is real: save the meal on the server. Mock food ids mean nothing there.
    return forward('POST', '/meals', { ...input, items: input.items.map(({ foodId: _f, ...rest }) => rest) });
  }
  const meal = buildMeal(input);
  d.meals.push(meal);
  return meal;
});
on('GET', '/meal-plans/:id', ({ d, params }) => {
  const plan = allPlans(d).find(p => p.id === params[0]);
  if (!plan) throw notFound();
  return planSummary(d, plan);
});
on('PATCH', '/meal-plans/:id', ({ d, body, params }) => {
  const i = d.plans.findIndex(p => p.id === params[0]);
  if (i < 0) throw notFound();
  d.plans[i] = { ...d.plans[i], ...body };
  return planSummary(d, d.plans[i]);
});
on('DELETE', '/meal-plans/:id', ({ d, params }) => {
  d.plans = d.plans.filter(p => p.id !== params[0]);
  if (d.activePlan?.planId === params[0]) d.activePlan = null;
  return { deleted: true };
});
on('POST', '/meal-plans/:id/activate', ({ d, params }) => {
  const plan = allPlans(d).find(p => p.id === params[0]);
  if (!plan) throw notFound();
  d.activePlan = { planId: plan.id, startDate: today() };
  return planSummary(d, plan);
});
on('POST', '/meal-plans/active/deactivate', ({ d }) => {
  d.activePlan = null;
  return { active: false };
});
on('POST', '/meal-plans/:id/log', ({ d, body, params }) => {
  const plan = allPlans(d).find(p => p.id === params[0]);
  if (!plan) throw notFound();
  const dayIndex: number = body?.dayIndex ?? 1;
  const chosen = (plan.items ?? []).filter(i => i.dayIndex === dayIndex && (!body?.mealType || i.mealType === body.mealType));
  if (chosen.length === 0) throw new ApiError(400, 'VALIDATION_ERROR', 'The plan has nothing for that day or meal');
  const inputs = [...new Set(chosen.map(i => i.mealType))].map(
    (mealType): MealInput => ({
      mealType,
      logDate: body?.logDate ?? today(),
      inputMethod: 'meal_plan',
      title: plan.name,
      items: chosen
        .filter(i => i.mealType === mealType)
        .map(({ id: _id, dayIndex: _d, mealType: _m, ...rest }: PlanItem) => rest),
    }),
  );
  if (!isMocked('meals') && forward) {
    const send = forward;
    return Promise.all(
      inputs.map(input => send('POST', '/meals', { ...input, items: input.items.map(({ foodId: _f, ...rest }) => rest) })),
    );
  }
  const meals = inputs.map(input => buildMeal(input));
  d.meals.push(...meals);
  return meals;
});

// weight
on('POST', '/weight', ({ d, body }) => {
  const loggedOn: string = body.loggedOn ?? today();
  d.weights = d.weights.filter(w => w.loggedOn !== loggedOn);
  const log: WeightLog = { id: uid(), weightKg: body.weightKg, loggedOn, remarks: body.remarks ?? null };
  d.weights.push(log);
  return log;
});
on('GET', '/weight', ({ d, query }) => {
  const from = query.get('from') ?? '0000-00-00';
  const to = query.get('to') ?? '9999-99-99';
  return d.weights.filter(w => w.loggedOn >= from && w.loggedOn <= to).sort((a, b) => a.loggedOn.localeCompare(b.loggedOn));
});

// water
on('GET', '/water', ({ d, query }) => waterDay(d, query.get('date') ?? today()));
on('POST', '/water', ({ d, body }) => {
  const logDate: string = body.logDate ?? today();
  d.water.push({ id: uid(), amountMl: body.amountMl, logDate, loggedAt: new Date().toISOString() });
  return waterDay(d, logDate);
});
on('DELETE', '/water/:id', ({ d, params }) => {
  const log = d.water.find(w => w.id === params[0]);
  if (!log) throw notFound();
  d.water = d.water.filter(w => w.id !== params[0]);
  return waterDay(d, log.logDate);
});

// exercise
on('GET', '/exercise', ({ d, query }) => exerciseDay(d, query.get('date') ?? today()));
on('POST', '/exercise', ({ d, body }) => {
  const logDate: string = body.logDate ?? today();
  d.exercise.push({
    id: uid(),
    activity: body.activity,
    title: body.title?.trim() || null,
    intensity: body.intensity ?? null,
    durationMin: body.durationMin ?? null,
    steps: body.steps ?? null,
    caloriesKcal: body.caloriesKcal,
    logDate,
    loggedAt: new Date().toISOString(),
  });
  return exerciseDay(d, logDate);
});
on('PUT', '/exercise/steps', ({ d, body }) => {
  const logDate: string = body.logDate ?? today();
  const kept = d.exercise.filter(e => !(e.activity === 'steps_auto' && e.logDate === logDate));
  const before = d.exercise.find(e => e.activity === 'steps_auto' && e.logDate === logDate);
  d.exercise = body.steps
    ? [
        ...kept,
        {
          id: before?.id ?? uid(),
          activity: 'steps_auto',
          intensity: null,
          durationMin: null,
          steps: body.steps,
          caloriesKcal: body.caloriesKcal,
          logDate,
          loggedAt: before?.loggedAt ?? new Date().toISOString(),
        },
      ]
    : kept;
  return exerciseDay(d, logDate);
});
on('PATCH', '/exercise/:id', ({ d, params, body }) => {
  const log = d.exercise.find(e => e.id === params[0]);
  if (!log) throw notFound();
  log.title = body.title?.trim() || null;
  return exerciseDay(d, log.logDate);
});
on('DELETE', '/exercise/:id', ({ d, params }) => {
  const log = d.exercise.find(e => e.id === params[0]);
  if (!log) throw notFound();
  d.exercise = d.exercise.filter(e => e.id !== params[0]);
  d.runs = d.runs.filter(r => r.exerciseLogId !== params[0]);
  return exerciseDay(d, log.logDate);
});

// runs
const withoutLog = ({ exerciseLogId, ...run }: Db['runs'][number]): Run => run;
on('GET', '/runs', ({ d }) => [...d.runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map(withoutLog));
// The demo has no map provider behind it.
on('GET', '/runs/map/status', () => ({ available: false, google: true }));
on('POST', '/runs', ({ d, body }) => {
  const input = body as Run;
  const existing = d.runs.find(r => r.id === input.id);
  if (existing) {
    // The same run again: only its name is taken.
    existing.title = input.title;
    return withoutLog(existing);
  }
  const exerciseLogId = uid();
  d.exercise.push({
    id: exerciseLogId,
    activity: KINDS[input.kind ?? 'run'].activity,
    intensity: null,
    durationMin: Math.max(1, Math.round(input.durationS / 60)),
    steps: null,
    caloriesKcal: input.caloriesKcal,
    logDate: input.logDate,
    loggedAt: new Date().toISOString(),
  });
  d.runs.push({ ...input, exerciseLogId });
  return input;
});
on('DELETE', '/runs/:id', ({ d, params }) => {
  const run = d.runs.find(r => r.id === params[0]);
  if (!run) throw notFound();
  d.runs = d.runs.filter(r => r !== run);
  d.exercise = d.exercise.filter(e => e.id !== run.exerciseLogId);
  return { deleted: true };
});

// settings
on('GET', '/settings', ({ d }) => d.settings);
on('PATCH', '/settings', ({ d, body }) => {
  d.settings = { ...d.settings, ...body };
  // The server returns times with seconds.
  for (const key of ['waterReminderStart', 'waterReminderEnd', 'dailyReportTime'] as const) {
    if (d.settings[key].length === 5) d.settings[key] = `${d.settings[key]}:00`;
  }
  return d.settings;
});
on('PUT', '/settings/push-token', () => ({ registered: true }));
on('DELETE', '/settings/push-token', () => ({ registered: false }));

// dashboard
on('GET', '/dashboard/today', ({ d }) => dashboard(d, today()));
on('GET', '/dashboard/day', ({ d, query }) => dashboard(d, query.get('date') ?? today()));
on('GET', '/dashboard/trends', ({ d, query }): Trends | AllTrends => {
  const range = (query.get('range') ?? '7d') as Trends['range'];
  if (query.get('metric') === 'all') {
    const metrics = Object.keys(METRIC_KEY) as Metric[];
    return { range, metrics: Object.fromEntries(metrics.map(m => [m, trendOf(d, m, range)])) as AllTrends['metrics'] };
  }
  return trendOf(d, (query.get('metric') ?? 'calories') as Metric, range);
});

function trendOf(d: Parameters<typeof goalOn>[0], metric: Metric, range: Trends['range']): Trends {
  const days = parseInt(range, 10);
  const key = METRIC_KEY[metric];
  const series = Array.from({ length: days }, (_, i) => {
    const date = addDays(today(), i - days + 1);
    const totals = sumNutrients(d.meals.filter(m => m.logDate === date).map(m => m.totals));
    return { date, value: totals[key] ?? 0 };
  });
  const logged = series.filter(s => s.value > 0);
  const average = logged.length ? Math.round(logged.reduce((s, p) => s + p.value, 0) / logged.length) : 0;
  return { metric, range, target: goalOn(d, today())?.[key] ?? null, average, series };
}

// community: the demo has no other people, so the feed is this user's posts plus two samples.
const SAMPLE_POSTS: CommunityPost[] = [
  {
    id: 'sample-1',
    kind: 'meal',
    message: 'Sunday special: paneer tikka with mint chutney. High protein and so filling!',
    imageUrl: null,
    author: { id: 'sample-user-1', name: 'Priya' },
    meal: { mealType: 'lunch', caloriesKcal: 420, proteinG: 28, carbsG: 18, fatG: 26, items: ['Paneer tikka', 'Mint chutney', 'Salad'] },
    run: null,
    logDate: null,
    likeCount: 12,
    likedByMe: false,
    commentCount: 0,
    isMine: false,
    createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  },
  {
    id: 'sample-2',
    kind: 'report',
    message: 'Hit my protein goal five days in a row.',
    imageUrl: null,
    author: { id: 'sample-user-2', name: 'Arjun' },
    meal: null,
    run: null,
    logDate: addDays(today(), -1),
    likeCount: 7,
    likedByMe: false,
    commentCount: 0,
    isMine: false,
    createdAt: new Date(Date.now() - 20 * 3600_000).toISOString(),
  },
];

function findPost(d: Db, id: string): CommunityPost {
  const post = [...d.posts, ...SAMPLE_POSTS].find(p => p.id === id);
  if (!post) throw new ApiError(404, 'NOT_FOUND', 'Post not found');
  return post;
}

on('GET', '/community/posts', ({ d }): CommunityFeed => ({
  posts: [...d.posts, ...SAMPLE_POSTS]
    .filter(p => !d.hiddenPosts.includes(p.id))
    .map(p => ({ ...p, commentCount: d.comments[p.id]?.length ?? 0 }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  nextCursor: null,
}));
on('GET', '/community/posts/:id/comments', ({ d, params }) => {
  findPost(d, params[0]);
  return { comments: d.comments[params[0]] ?? [] };
});
on('POST', '/community/posts/:id/comments', ({ d, params, body }) => {
  findPost(d, params[0]);
  const comments = (d.comments[params[0]] ??= []);
  comments.push({
    id: uid(),
    body: String(body.body).trim(),
    author: { id: currentUser(d).id, name: d.profile?.username || d.profile?.firstName || 'Someone' },
    isMine: true,
    canDelete: true,
    createdAt: new Date().toISOString(),
  });
  return { comments, commentCount: comments.length };
});
on('DELETE', '/community/posts/:id/comments/:id', ({ d, params }) => {
  const comments = (d.comments[params[0]] ?? []).filter(c => c.id !== params[1]);
  d.comments[params[0]] = comments;
  return { id: params[1], commentCount: comments.length };
});
on('POST', '/community/posts', ({ d, body }): CommunityPost => {
  const tracked = d.runs.find(r => r.id === body.runId);
  const logged = d.meals.find(m => m.id === body.mealId);
  const post: CommunityPost = {
    id: uid(),
    kind: body.kind,
    message: body.message?.trim() || null,
    imageUrl: body.imageBase64 ? `data:${body.mediaType ?? 'image/jpeg'};base64,${String(body.imageBase64).replace(/^data:[^,]+,/, '')}` : null,
    report: body.kind === 'report' ? reportSnapshot(d, body.logDate ?? today()) : null,
    author: { id: currentUser(d).id, name: d.profile?.username || d.profile?.firstName || 'Someone' },
    meal: logged
      ? {
          mealType: logged.mealType,
          caloriesKcal: logged.totals.caloriesKcal,
          proteinG: logged.totals.proteinG,
          carbsG: logged.totals.carbsG,
          fatG: logged.totals.fatG,
          fiberG: logged.totals.fiberG ?? 0,
          items: logged.items.map(i => i.name),
          showNutrition: body.showNutrition === true,
        }
      : null,
    run: tracked
      ? {
          kind: tracked.kind ?? 'run',
          title: tracked.title,
          distanceM: tracked.distanceM,
          durationS: tracked.durationS,
          caloriesKcal: tracked.caloriesKcal,
        }
      : null,
    logDate: body.logDate ?? tracked?.logDate ?? null,
    likeCount: 0,
    likedByMe: false,
    commentCount: 0,
    isMine: true,
    createdAt: new Date().toISOString(),
  };
  d.posts.unshift(post);
  return post;
});
on('DELETE', '/community/posts/:id', ({ d, params }) => {
  if (!d.posts.some(p => p.id === params[0])) throw new ApiError(404, 'NOT_FOUND', 'Post not found');
  d.posts = d.posts.filter(p => p.id !== params[0]);
  return { id: params[0] };
});
for (const [method, like] of [['PUT', true], ['DELETE', false]] as const) {
  on(method, '/community/posts/:id/like', ({ d, params }) => {
    const post = findPost(d, params[0]);
    if (post.likedByMe !== like) {
      post.likedByMe = like;
      post.likeCount = Math.max(0, post.likeCount + (like ? 1 : -1));
    }
    return { likeCount: post.likeCount, likedByMe: post.likedByMe };
  });
}
on('GET', '/shares/summary', () => ({ unseen: 0, requests: 0 }));
on('GET', '/shares/people', () => ({ people: [], auto: [] }));
// The demo has no dietitians. The guest version has a made-up one, who says so, to try writing
// to: what is sent stays in the browser and nobody answers.
const SAMPLE_DIETITIAN: Person = { id: 'sample-dietitian', username: 'sample_dietitian', name: 'Sample dietitian' };
const sampleChat = (d: Db): ChatMessage[] => {
  const at = `${addDays(today(), -1)}T10:00:00.000Z`;
  const hello: ChatMessage = {
    id: 'sample-hello', senderId: SAMPLE_DIETITIAN.id, isMine: false, reaction: null, createdAt: at, deliveredAt: at, readAt: at,
    body: 'This is a sample chat, so nobody will answer. Tap the microphone and speak in your own language: your message is written out for you, without the pauses, to check and send.',
  };
  return [hello, ...(d.chat ?? [])];
};
const findMessage = (d: Db, id: string) => {
  const message = sampleChat(d).find(m => m.id === id);
  if (!message) throw new ApiError(404, 'NOT_FOUND', 'Message not found');
  return message;
};
on('GET', '/dietitian/me', () => ({ isDietitian: false, dietitians: isGuest ? [{ user: SAMPLE_DIETITIAN, since: `${addDays(today(), -7)}T10:00:00.000Z` }] : [] }));
on('GET', '/chat/:id/messages', ({ d }) => ({ user: SAMPLE_DIETITIAN, messages: sampleChat(d), hasMore: false }));
on('POST', '/chat/:id/messages', ({ d, body }) => {
  const to = body.replyToId ? findMessage(d, String(body.replyToId)) : null;
  const message: ChatMessage = {
    id: uid(), senderId: d.user?.id ?? 'me', isMine: true, body: String(body.body), reaction: null,
    replyTo: to && { id: to.id, isMine: to.isMine, body: to.body.slice(0, 120) },
    createdAt: new Date().toISOString(), deliveredAt: null, readAt: null,
  };
  d.chat = [...(d.chat ?? []), message];
  return message;
});
on('PUT', '/chat/messages/:id/reaction', ({ d, params, body }) => ({ ...findMessage(d, params[0]), reaction: String(body.emoji ?? '') || null }));
for (const [method, pattern] of [['GET', '/referrals/codes/:id'], ['POST', '/referrals/redeem']] as const) {
  on(method, pattern, () => {
    throw new ApiError(404, 'CODE_NOT_FOUND', 'The demo has no dietitians, so no code works here.');
  });
}
on('GET', '/chat/unread', () => ({ unread: 0 }));
on('GET', '/chat/threads', ({ d }) => (isGuest ? [{ user: SAMPLE_DIETITIAN, role: 'dietitian', lastMessage: sampleChat(d).at(-1), unread: 0 }] : []));
on('POST', '/shares', () => {
  throw new ApiError(404, 'USER_NOT_FOUND', 'No one has that username. The demo has no other people to share with.');
});

on('POST', '/community/posts/:id/report', ({ d, params }) => {
  findPost(d, params[0]);
  if (!d.hiddenPosts.includes(params[0])) d.hiddenPosts.push(params[0]);
  return { id: params[0] };
});

// reports
/** What was done on a day, the way the server adds it up for a report. */
function reportActivity(d: Db, date: string): { activities: ReportActivity[]; runs: ReportRun[] } {
  const tracked = d.runs.filter(r => r.logDate === date);
  const byKey = new Map<string, ReportActivity>();
  for (const log of d.exercise.filter(e => e.logDate === date)) {
    if (log.activity === STEPS_KEY || log.activity === PHONE_STEPS_KEY || log.activity === MANUAL_KEY) continue;
    const entry = byKey.get(log.activity) ?? { key: log.activity, label: activityLabel(log.activity), minutes: 0, caloriesKcal: 0, distanceM: 0 };
    entry.minutes += log.durationMin ?? 0;
    entry.caloriesKcal += log.caloriesKcal;
    entry.distanceM += tracked.find(r => r.exerciseLogId === log.id)?.distanceM ?? 0;
    byKey.set(log.activity, entry);
  }
  return {
    activities: [...byKey.values()].sort((a, b) => b.minutes - a.minutes),
    runs: tracked.map(r => ({
      kind: r.kind ?? 'run',
      title: r.title,
      distanceM: r.distanceM,
      durationS: r.durationS,
      caloriesKcal: r.caloriesKcal,
      // Only the shape of the route, fitted into a 100 x 100 box.
      path: fitRoute(r.route, 100, 100, 0)
        .lines.filter(line => line.length > 1)
        .map(line => line.map(p => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10] as [number, number])),
    })),
  };
}

function reportInsights(d: Db, day: DayDashboard) {
  return buildInsights({
    date: day.date,
    dayOver: day.date < today(),
    firstName: (d.profile?.firstName || d.profile?.username || '').trim().split(/\s+/)[0] || null,
    goalType: goalOn(d, day.date)?.goalType ?? null,
    dietPreference: d.profile?.dietPreference ?? null,
    mealsLogged: day.meals.length,
    totals: day.totals,
    targets: day.targets,
    byMealType: day.byMealType!,
    water: day.water!,
    exercise: day.exercise!,
    activities: reportActivity(d, day.date).activities,
    streak: day.streak,
  });
}

/** The day as report data, the way the server keeps a shared report. */
function reportSnapshot(d: Db, date: string): ReportSnapshot {
  const day = dashboard(d, date);
  return {
    date: day.date,
    firstName: (d.profile?.firstName || d.profile?.username || '').trim().split(/\s+/)[0] || null,
    totals: day.totals,
    targets: day.targets,
    remaining: day.remaining,
    water: day.water!,
    exercise: day.exercise!,
    streak: day.streak,
    meals: (['breakfast', 'lunch', 'dinner', 'snack'] as const)
      .map(mealType => {
        const meals = day.meals.filter(m => m.mealType === mealType);
        return {
          mealType,
          caloriesKcal: meals.reduce((sum, m) => sum + m.totals.caloriesKcal, 0),
          foods: meals.flatMap(m => (m.items.length ? m.items.map(i => i.name) : m.title ? [m.title] : [])),
          logged: meals.length > 0,
        };
      })
      .filter(m => m.logged)
      .map(({ mealType, caloriesKcal, foods }) => ({ mealType, caloriesKcal, foods })),
    ...reportActivity(d, day.date),
    insights: reportInsights(d, day),
  };
}

on('GET', '/reports/daily', ({ d, query }): DailyReport => {
  const day = dashboard(d, query.get('date') ?? today());
  const p = progressDay(d, day.date);
  const insights = reportInsights(d, day);
  return {
    date: day.date,
    headline: insights.headline,
    insights,
    goalMet: day.targets ? p.goalMet : null,
    caloriesMet: p.caloriesMet,
    proteinMet: p.proteinMet,
    mealsLogged: day.meals.length,
    totals: day.totals,
    targets: day.targets,
    remaining: day.remaining,
    macroSplit: day.macroSplit!,
    byMealType: day.byMealType!,
    water: day.water!,
    exercise: day.exercise,
    ...reportActivity(d, day.date),
    streak: day.streak,
  };
});
on('POST', '/reports/daily/send', () => ({ sent: { email: false, push: 0 } }));

export async function mockRequest<T>(method: string, fullPath: string, body?: unknown): Promise<T> {
  const d = await load();
  const [path, search = ''] = fullPath.split('?');
  await wait(180);
  for (const [m, re, handler] of routes) {
    if (m !== method) continue;
    const match = path.match(re);
    if (!match) continue;
    const result = await handler({ d, body: body ?? {}, query: new URLSearchParams(search), params: match.slice(1) });
    if (method !== 'GET') await save();
    return JSON.parse(JSON.stringify(result ?? null)) as T;
  }
  throw new ApiError(404, 'NOT_FOUND', `No mock for ${method} ${path}`);
}
