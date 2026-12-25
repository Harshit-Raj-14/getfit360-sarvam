import { and, asc, eq, getTableColumns, gte, isNotNull, isNull, lte, notInArray, or, SQL, sql } from 'drizzle-orm';
import { db, Executor } from '../../db/client';
import { mealLogs, mealPlanItems, mealPlans, userMealPlans } from '../../db/schema';
import { addDays, daysBetween, todayIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { sumTotals } from '../../lib/totals';
import { assertFoodsVisible } from './foodService';
import { createMeals, MealItemInput } from './mealService';
import { userTimezone } from './weightService';

// A meal plan is a reusable template: items grouped by meal type (and by day, for
// multi-day plans). A one-day plan is a "quick meal" the user logs in one tap.
//
// A dietitian also keeps plans in her plan library (is_library): they are hers, but they are
// not plans she follows, so they stay out of her own Meal plans. She sends one to a client as
// a copy, which is then the client's plan (dietitianService.ts).

type MealType = (typeof mealPlanItems.$inferInsert)['mealType'];

export interface PlanItemInput extends Omit<MealItemInput, 'confidence'> {
  /** The id of an item the plan already has. It keeps that id, so meals logged from it still count as following the plan. */
  id?: string;
  dayIndex: number;
  mealType: MealType;
  /** How to cook or prepare it. The app shows it behind a small icon on the food. */
  cookingInstructions?: string | null;
}

export interface PlanInput {
  name: string;
  description?: string | null;
  durationDays: number;
  items: PlanItemInput[];
}

/** How far back a client's following of their plan is counted. */
const ADHERENCE_DAYS = 7;

const planColumns = {
  id: mealPlans.id,
  name: mealPlans.name,
  description: mealPlans.description,
  isTemplate: mealPlans.isTemplate,
  ownerUserId: mealPlans.ownerUserId,
  createdByUserId: mealPlans.createdByUserId,
  durationDays: mealPlans.durationDays,
  createdAt: mealPlans.createdAt,
  updatedAt: mealPlans.updatedAt,
};

const itemColumns = {
  id: mealPlanItems.id,
  mealPlanId: mealPlanItems.mealPlanId,
  dayIndex: mealPlanItems.dayIndex,
  mealType: mealPlanItems.mealType,
  foodId: mealPlanItems.foodId,
  name: mealPlanItems.name,
  quantity: mealPlanItems.quantity,
  unit: mealPlanItems.unit,
  grams: mealPlanItems.grams,
  caloriesKcal: mealPlanItems.caloriesKcal,
  proteinG: mealPlanItems.proteinG,
  carbsG: mealPlanItems.carbsG,
  fatG: mealPlanItems.fatG,
  sugarG: mealPlanItems.sugarG,
  fiberG: mealPlanItems.fiberG,
  sodiumMg: mealPlanItems.sodiumMg,
  cookingInstructions: mealPlanItems.cookingInstructions,
};

/** System templates plus the user's own plans. A dietitian's library is not among them. */
const visibleTo = (userId: string) => or(isNull(mealPlans.ownerUserId), and(eq(mealPlans.ownerUserId, userId), eq(mealPlans.isLibrary, false)));

/** The plans a dietitian keeps to send to clients. */
const inLibraryOf = (userId: string) => and(eq(mealPlans.ownerUserId, userId), eq(mealPlans.isLibrary, true));

/** The user's active plan, joined to a plan: the row is there only for the plan that is active. */
const isActivePlan = (userId: string) =>
  and(eq(userMealPlans.mealPlanId, mealPlans.id), eq(userMealPlans.userId, userId), eq(userMealPlans.isActive, true));

interface LoadOptions {
  where?: SQL;
  ex?: Executor;
  /** With a day, the planned items the user has logged a meal from on that day come along too. */
  loggedOn?: string;
  /** The user's plan library instead of the plans they can follow. */
  library?: boolean;
}

/**
 * Plans with their items, read in one statement: each row is a plan with one of its items
 * (or with none, for a plan that has no items) and, on the active plan, the day it started.
 */
async function loadPlans(userId: string, { where, ex = db, loggedOn, library = false }: LoadOptions = {}) {
  const loggedItemIds = loggedOn
    ? sql<string[]>`(
        select coalesce(json_agg(${mealLogs.mealPlanItemId}), '[]'::json)
        from ${mealLogs}
        where ${mealLogs.userId} = ${userId} and ${mealLogs.logDate} = ${loggedOn} and ${mealLogs.mealPlanItemId} is not null
      )`
    : sql<string[]>`'[]'::json`;
  const rows = await ex
    .select({ plan: planColumns, item: itemColumns, activeSince: userMealPlans.startDate, loggedItemIds })
    .from(mealPlans)
    .leftJoin(userMealPlans, isActivePlan(userId))
    .leftJoin(mealPlanItems, eq(mealPlanItems.mealPlanId, mealPlans.id))
    .where(and(library ? inLibraryOf(userId) : visibleTo(userId), where))
    .orderBy(asc(mealPlans.name), asc(mealPlans.id), asc(mealPlanItems.dayIndex), asc(mealPlanItems.sortOrder));

  type Row = (typeof rows)[number];
  const plans = new Map<string, { plan: Row['plan']; activeSince: string | null; loggedItemIds: string[]; items: Omit<NonNullable<Row['item']>, 'mealPlanId'>[] }>();
  for (const row of rows) {
    const entry = plans.get(row.plan.id) ?? { plan: row.plan, activeSince: row.activeSince, loggedItemIds: row.loggedItemIds, items: [] };
    plans.set(row.plan.id, entry);
    if (row.item) {
      const { mealPlanId, ...item } = row.item;
      entry.items.push(item);
    }
  }
  return [...plans.values()].map(({ plan: { ownerUserId, createdByUserId, ...plan }, activeSince, loggedItemIds, items }) => ({
    ...plan,
    isOwn: ownerUserId === userId,
    // Made for the owner by someone else: their dietitian.
    fromDietitian: createdByUserId !== null && createdByUserId !== ownerUserId,
    isActive: activeSince !== null,
    totals: sumTotals(items),
    items,
    activeSince,
    loggedItemIds,
  }));
}

/** A plan as the app gets it: when it was started and what was logged from it are for this file only. */
function withoutStart<T extends { activeSince: string | null; loggedItemIds: string[] }>({ activeSince, loggedItemIds, ...plan }: T) {
  return plan;
}

function assertDaysInRange(items: PlanItemInput[], durationDays: number) {
  if (items.some(i => i.dayIndex > durationDays)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'An item is on a day beyond the plan length');
  }
}

const foodIdsOf = (items: PlanItemInput[]) => items.map(i => i.foodId).filter((v): v is string => !!v);

async function insertItems(ex: Executor, userId: string, mealPlanId: string, items: PlanItemInput[]) {
  await assertFoodsVisible(userId, foodIdsOf(items), ex);
  // A new plan's items are new, whatever ids they came with (a copy of another plan's items).
  await ex.insert(mealPlanItems).values(items.map(({ id: _id, ...item }, index) => ({ ...item, mealPlanId, sortOrder: index })));
}

/** Every column of an item that an edit may change, set to the value just sent. */
const itemAsSent = Object.fromEntries(
  Object.entries(getTableColumns(mealPlanItems))
    .filter(([key]) => key !== 'id' && key !== 'mealPlanId')
    .map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)]),
);

/**
 * Makes a plan's items what was sent. An item sent with the id it already has is changed in
 * place, so the meals logged from it stay linked to it; the others are new, and the ones left
 * out are removed.
 */
async function replaceItems(ex: Executor, userId: string, mealPlanId: string, items: PlanItemInput[]) {
  await assertFoodsVisible(userId, foodIdsOf(items), ex);
  const existing = new Set((await ex.select({ id: mealPlanItems.id }).from(mealPlanItems).where(eq(mealPlanItems.mealPlanId, mealPlanId))).map(r => r.id));
  const kept = new Set<string>();
  const rows = items.map(({ id, ...item }, index) => {
    // Only an id of this plan, and only once: a second item with the same id is a copy of the first.
    const keep = id && existing.has(id) && !kept.has(id) ? id : undefined;
    if (keep) kept.add(keep);
    return { ...item, id: keep, cookingInstructions: item.cookingInstructions ?? null, mealPlanId, sortOrder: index };
  });
  await ex.delete(mealPlanItems).where(and(eq(mealPlanItems.mealPlanId, mealPlanId), kept.size > 0 ? notInArray(mealPlanItems.id, [...kept]) : undefined));
  if (rows.length > 0) await ex.insert(mealPlanItems).values(rows).onConflictDoUpdate({ target: mealPlanItems.id, set: itemAsSent });
}

export async function listPlans(userId: string) {
  return (await loadPlans(userId)).map(withoutStart);
}

export async function listLibraryPlans(userId: string) {
  return (await loadPlans(userId, { library: true })).map(withoutStart);
}

export async function getPlan(userId: string, planId: string, ex: Executor = db, library = false) {
  const [plan] = await loadPlans(userId, { where: eq(mealPlans.id, planId), ex, library });
  if (!plan) throw new AppError(404, 'NOT_FOUND', 'Meal plan not found');
  return withoutStart(plan);
}

interface CreateOptions {
  /** The dietitian, when one makes the plan for the user. */
  createdBy?: string;
  /** Goes into the user's plan library instead of their meal plans. */
  library?: boolean;
  /** The library plan this one is a copy of. */
  sourcePlanId?: string | null;
}

export async function createPlan(userId: string, input: PlanInput, { createdBy, library = false, sourcePlanId = null }: CreateOptions = {}) {
  const { items, ...fields } = input;
  assertDaysInRange(items, fields.durationDays);

  return db.transaction(async tx => {
    const [plan] = await tx
      .insert(mealPlans)
      .values({ ...fields, ownerUserId: userId, createdByUserId: createdBy ?? null, isLibrary: library, sourcePlanId })
      .returning({ id: mealPlans.id });
    await insertItems(tx, userId, plan.id, items);
    return getPlan(userId, plan.id, tx, library);
  });
}

/** Sending `items` replaces the whole item list. */
export async function updatePlan(userId: string, planId: string, update: Partial<PlanInput>, library = false) {
  const { items, ...fields } = update;

  return db.transaction(async tx => {
    const [plan] = await tx
      .update(mealPlans)
      .set({ ...fields, updatedAt: new Date() })
      .where(and(eq(mealPlans.id, planId), eq(mealPlans.ownerUserId, userId), eq(mealPlans.isLibrary, library)))
      .returning({ durationDays: mealPlans.durationDays });
    if (!plan) throw new AppError(404, 'NOT_FOUND', 'Meal plan not found');

    if (items) {
      assertDaysInRange(items, plan.durationDays);
      await replaceItems(tx, userId, planId, items);
    }
    return getPlan(userId, planId, tx, library);
  });
}

export async function deletePlan(userId: string, planId: string, library = false) {
  const deleted = await db
    .delete(mealPlans)
    .where(and(eq(mealPlans.id, planId), eq(mealPlans.ownerUserId, userId), eq(mealPlans.isLibrary, library)))
    .returning({ id: mealPlans.id });
  if (deleted.length === 0) throw new AppError(404, 'NOT_FOUND', 'Meal plan not found');
}

/**
 * Logs a plan's items as real meals: one meal per meal type on the chosen day
 * of the plan, optionally only one meal type.
 */
export async function logPlan(
  userId: string,
  planId: string,
  opts: { dayIndex: number; mealType?: MealType; logDate?: string },
) {
  return logFromPlan(userId, await getPlan(userId, planId), opts);
}

/** The same for a plan already in hand. All the meals of the day are saved together, or none. */
function logFromPlan(
  userId: string,
  plan: Awaited<ReturnType<typeof getPlan>>,
  opts: { dayIndex: number; mealType?: MealType; logDate?: string },
) {
  const chosen = plan.items.filter(
    i => i.dayIndex === opts.dayIndex && (!opts.mealType || i.mealType === opts.mealType),
  );
  if (chosen.length === 0) throw new AppError(400, 'VALIDATION_ERROR', 'The plan has nothing for that day or meal');

  return createMeals(
    userId,
    [...new Set(chosen.map(i => i.mealType))].map(mealType => {
      const group = chosen.filter(i => i.mealType === mealType);
      return {
        mealType,
        logDate: opts.logDate,
        inputMethod: 'meal_plan' as const,
        title: plan.name,
        mealPlanItemId: group[0].id,
        // What is eaten goes into the diary; how to cook it stays with the plan.
        items: group.map(({ id, dayIndex, mealType: _type, cookingInstructions: _how, ...item }) => item),
      };
    }),
  );
}

/** One active plan per user: activating a plan ends the previous one and starts this one today. */
export async function activatePlan(userId: string, planId: string) {
  await getPlan(userId, planId);
  const today = todayIn(await userTimezone(userId));
  await db.transaction(async tx => {
    await tx
      .update(userMealPlans)
      .set({ isActive: false, endDate: today })
      .where(and(eq(userMealPlans.userId, userId), eq(userMealPlans.isActive, true)));
    await tx.insert(userMealPlans).values({ userId, mealPlanId: planId, startDate: today });
  });
  return getPlan(userId, planId);
}

export async function deactivatePlan(userId: string) {
  const today = todayIn(await userTimezone(userId));
  await db
    .update(userMealPlans)
    .set({ isActive: false, endDate: today })
    .where(and(eq(userMealPlans.userId, userId), eq(userMealPlans.isActive, true)));
}

/** Which day of a plan a calendar day falls on; the plan repeats after its last day. */
const dayIndexOn = (activeSince: string, durationDays: number, date: string) => (Math.max(daysBetween(activeSince, date), 0) % durationDays) + 1;

/** The active plan on a calendar day, with what was logged from it that day. */
async function activePlanOn(userId: string, date: string) {
  // The active plan, its items and what was logged from it that day, in one statement: only
  // the active plan has a start date.
  const [found] = await loadPlans(userId, { where: isNotNull(userMealPlans.startDate), loggedOn: date });
  if (!found?.activeSince) return null;
  return { plan: withoutStart(found), dayIndex: dayIndexOn(found.activeSince, found.durationDays, date), loggedItemIds: new Set(found.loggedItemIds) };
}

/** What the active plan says to eat on a day, and which of those meals are already logged. */
export async function getActiveDay(userId: string, date?: string) {
  const day = date ?? todayIn(await userTimezone(userId));
  const active = await activePlanOn(userId, day);
  if (!active) return { date: day, plan: null, dayIndex: null, meals: [] };

  const todays = active.plan.items.filter(i => i.dayIndex === active.dayIndex);
  const loggedIds = active.loggedItemIds;

  const meals = [...new Set(todays.map(i => i.mealType))].map(mealType => {
    const items = todays.filter(i => i.mealType === mealType);
    return { mealType, totals: sumTotals(items), items, logged: items.some(i => loggedIds.has(i.id)) };
  });

  return {
    date: day,
    // `fromDietitian`: the app then offers these foods as recommended by the user's dietitian.
    plan: { id: active.plan.id, name: active.plan.name, fromDietitian: active.plan.fromDietitian },
    dayIndex: active.dayIndex,
    meals,
  };
}

/** Logs one planned meal of the active plan for a day. */
export async function logActiveMeal(userId: string, opts: { mealType: MealType; logDate?: string }) {
  const day = opts.logDate ?? todayIn(await userTimezone(userId));
  const active = await activePlanOn(userId, day);
  if (!active) throw new AppError(409, 'NO_ACTIVE_PLAN', 'There is no active meal plan');
  // The plan was just read to find today's place in it: it is not read again.
  const [meal] = await logFromPlan(userId, active.plan, { dayIndex: active.dayIndex, mealType: opts.mealType, logDate: day });
  return meal;
}

/**
 * How closely the user has followed their active plan over the last days, up to `today`: for
 * each day since the plan started, how many meals it planned and how many of those were
 * logged from it. For a dietitian looking at a client. Two statements.
 */
export async function planAdherence(userId: string, today: string, days = ADHERENCE_DAYS) {
  const [found] = await loadPlans(userId, { where: isNotNull(userMealPlans.startDate) });
  if (!found?.activeSince) return { plan: null, since: null, days: [], mealsPlanned: 0, mealsFollowed: 0 };

  const earliest = addDays(today, -(days - 1));
  const from = found.activeSince > earliest ? found.activeSince : earliest;
  const logged = await db
    .select({ date: mealLogs.logDate, itemId: mealLogs.mealPlanItemId })
    .from(mealLogs)
    .where(and(eq(mealLogs.userId, userId), gte(mealLogs.logDate, from), lte(mealLogs.logDate, today), isNotNull(mealLogs.mealPlanItemId)));

  const mealOf = new Map(found.items.map(i => [i.id, i.mealType]));
  const followedOn = new Map<string, Set<MealType>>();
  for (const row of logged) {
    const mealType = row.itemId ? mealOf.get(row.itemId) : undefined;
    if (!mealType) continue;
    followedOn.set(row.date, (followedOn.get(row.date) ?? new Set()).add(mealType));
  }

  const each: { date: string; dayIndex: number; mealsPlanned: number; mealsFollowed: number }[] = [];
  for (let date = from; date <= today; date = addDays(date, 1)) {
    const dayIndex = dayIndexOn(found.activeSince, found.durationDays, date);
    const planned = new Set(found.items.filter(i => i.dayIndex === dayIndex).map(i => i.mealType));
    const followed = followedOn.get(date);
    each.push({ date, dayIndex, mealsPlanned: planned.size, mealsFollowed: followed ? [...planned].filter(t => followed.has(t)).length : 0 });
  }
  return {
    plan: { id: found.id, name: found.name },
    since: found.activeSince,
    days: each,
    mealsPlanned: each.reduce((s, d) => s + d.mealsPlanned, 0),
    mealsFollowed: each.reduce((s, d) => s + d.mealsFollowed, 0),
  };
}
