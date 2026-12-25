import { randomUUID } from 'crypto';
import { and, asc, desc, eq, inArray, SQL } from 'drizzle-orm';
import { db, Executor } from '../../db/client';
import { aiAnalyses, mealLogItems, mealLogs, mealPlanItems } from '../../db/schema';
import { todayIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { sumTotals } from '../../lib/totals';
import { ownsPath } from '../../lib/storage/paths';
import { assertFoodsVisible } from './foodService';
import { userTimezone } from './weightService';

type MealType = (typeof mealLogs.$inferInsert)['mealType'];
type InputMethod = (typeof mealLogs.$inferInsert)['inputMethod'];

export interface MealItemInput {
  foodId?: string | null;
  name: string;
  quantity: number;
  unit: string;
  grams?: number | null;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG?: number | null;
  fiberG?: number | null;
  sodiumMg?: number | null;
  confidence?: number | null;
}

export interface MealInput {
  mealType: MealType;
  logDate?: string;
  loggedAt?: Date;
  inputMethod: InputMethod;
  title?: string | null;
  remarks?: string | null;
  photoPath?: string | null;
  aiAnalysisId?: string | null;
  mealPlanItemId?: string | null;
  items: MealItemInput[];
}

export type MealUpdate = Partial<Pick<MealInput, 'mealType' | 'logDate' | 'title' | 'remarks' | 'photoPath' | 'items'>>;

const mealColumns = {
  id: mealLogs.id,
  mealType: mealLogs.mealType,
  logDate: mealLogs.logDate,
  loggedAt: mealLogs.loggedAt,
  inputMethod: mealLogs.inputMethod,
  title: mealLogs.title,
  remarks: mealLogs.remarks,
  photoPath: mealLogs.photoPath,
  isFavorite: mealLogs.isFavorite,
  aiAnalysisId: mealLogs.aiAnalysisId,
  mealPlanItemId: mealLogs.mealPlanItemId,
  createdAt: mealLogs.createdAt,
  updatedAt: mealLogs.updatedAt,
};

const itemColumns = {
  id: mealLogItems.id,
  mealLogId: mealLogItems.mealLogId,
  foodId: mealLogItems.foodId,
  name: mealLogItems.name,
  quantity: mealLogItems.quantity,
  unit: mealLogItems.unit,
  grams: mealLogItems.grams,
  caloriesKcal: mealLogItems.caloriesKcal,
  proteinG: mealLogItems.proteinG,
  carbsG: mealLogItems.carbsG,
  fatG: mealLogItems.fatG,
  sugarG: mealLogItems.sugarG,
  fiberG: mealLogItems.fiberG,
  sodiumMg: mealLogItems.sodiumMg,
  confidence: mealLogItems.aiConfidence,
};

/**
 * Meals with their items and per-meal totals, read in one statement: each row is a meal
 * with one of its items (or with none, for a meal that has no items).
 */
async function loadMeals(userId: string, where: SQL | undefined, ex: Executor = db) {
  const rows = await ex
    .select({ meal: mealColumns, item: itemColumns })
    .from(mealLogs)
    .leftJoin(mealLogItems, and(eq(mealLogItems.mealLogId, mealLogs.id), eq(mealLogItems.userId, userId)))
    .where(and(eq(mealLogs.userId, userId), where))
    .orderBy(asc(mealLogs.loggedAt), asc(mealLogs.id), asc(mealLogItems.sortOrder), asc(mealLogItems.createdAt));

  type Row = (typeof rows)[number];
  const meals = new Map<string, { meal: Row['meal']; items: Omit<NonNullable<Row['item']>, 'mealLogId'>[] }>();
  for (const row of rows) {
    const entry = meals.get(row.meal.id) ?? { meal: row.meal, items: [] };
    meals.set(row.meal.id, entry);
    if (row.item) {
      const { mealLogId, ...item } = row.item;
      entry.items.push(item);
    }
  }
  return [...meals.values()].map(({ meal, items }) => ({ ...meal, totals: sumTotals(items), items }));
}

type SavedItem = Omit<Awaited<ReturnType<typeof loadMeals>>[number]['items'][number], never>;

/**
 * Writes the items of one or more meals in a single statement and gives them back per meal,
 * in the order they were given, as a read of the meal would.
 */
async function insertItems(ex: Executor, userId: string, meals: { mealLogId: string; items: MealItemInput[] }[]): Promise<Map<string, SavedItem[]>> {
  const values = meals.flatMap(({ mealLogId, items }) =>
    items.map(({ confidence, ...item }, index) => ({ ...item, aiConfidence: confidence ?? null, mealLogId, userId, sortOrder: index })),
  );
  const saved = new Map<string, SavedItem[]>(meals.map(m => [m.mealLogId, []]));
  if (values.length === 0) return saved;
  const rows = await ex.insert(mealLogItems).values(values).returning({ ...itemColumns, sortOrder: mealLogItems.sortOrder });
  for (const { mealLogId, sortOrder, ...item } of rows.sort((a, b) => a.sortOrder - b.sortOrder)) saved.get(mealLogId)?.push(item);
  return saved;
}

export async function getMeal(userId: string, mealId: string, ex: Executor = db) {
  const [meal] = await loadMeals(userId, eq(mealLogs.id, mealId), ex);
  if (!meal) throw new AppError(404, 'NOT_FOUND', 'Meal not found');
  return meal;
}

export async function listMealsForDay(userId: string, logDate?: string) {
  const date = logDate ?? todayIn(await userTimezone(userId));
  return loadMeals(userId, eq(mealLogs.logDate, date));
}

function assertOwnPhoto(userId: string, photoPath?: string | null) {
  if (photoPath && !ownsPath(userId, photoPath)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Photo does not exist');
  }
}

/** Throws unless every AI analysis named is one of this user's. */
async function assertOwnAnalyses(userId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  const found = await db
    .select({ id: aiAnalyses.id })
    .from(aiAnalyses)
    .where(and(inArray(aiAnalyses.id, unique), eq(aiAnalyses.userId, userId)));
  if (found.length !== unique.length) throw new AppError(400, 'VALIDATION_ERROR', 'AI analysis does not exist');
}

/**
 * Saves one or more meals, all or none. What must be true of them (the photo, the AI analysis
 * and the foods are the user's to use) is checked first, together; then two statements write
 * every meal and every item, and what those statements give back is the meals as saved, so
 * nothing is read again.
 */
export async function createMeals(userId: string, inputs: MealInput[]) {
  for (const input of inputs) assertOwnPhoto(userId, input.photoPath);
  const planItemIds = [...new Set(inputs.map(input => input.mealPlanItemId).filter((v): v is string => !!v))];
  const [today, plannedItems] = await Promise.all([
    inputs.some(input => !input.logDate) ? userTimezone(userId).then(todayIn) : null,
    planItemIds.length > 0
      ? db
          .select({ id: mealPlanItems.id })
          .from(mealPlanItems)
          .where(inArray(mealPlanItems.id, planItemIds))
          .then(rows => new Set(rows.map(r => r.id)))
      : new Set<string>(),
    assertOwnAnalyses(
      userId,
      inputs.map(input => input.aiAnalysisId).filter((v): v is string => !!v),
    ),
    assertFoodsVisible(
      userId,
      inputs.flatMap(input => input.items.map(i => i.foodId)).filter((v): v is string => !!v),
    ),
  ]);

  // Each meal's id is made here, so its items can be written with it in the same go.
  const prepared = inputs.map(({ items, ...fields }) => ({
    id: randomUUID(),
    // A planned item that is gone by now (the plan was changed meanwhile) is no reason to refuse the meal.
    fields: { ...fields, mealPlanItemId: fields.mealPlanItemId && plannedItems.has(fields.mealPlanItemId) ? fields.mealPlanItemId : null },
    items,
  }));
  return db.transaction(async tx => {
    const meals = await tx
      .insert(mealLogs)
      .values(prepared.map(p => ({ ...p.fields, id: p.id, userId, logDate: p.fields.logDate ?? today! })))
      .returning(mealColumns);
    const items = await insertItems(
      tx,
      userId,
      prepared.map(p => ({ mealLogId: p.id, items: p.items })),
    );
    return prepared.map(p => {
      const own = items.get(p.id) ?? [];
      return { ...meals.find(m => m.id === p.id)!, totals: sumTotals(own), items: own };
    });
  });
}

export async function createMeal(userId: string, input: MealInput) {
  const [meal] = await createMeals(userId, [input]);
  return meal;
}

/** Sending `items` replaces the whole item list. */
export async function updateMeal(userId: string, mealId: string, update: MealUpdate) {
  const { items, ...fields } = update;
  assertOwnPhoto(userId, fields.photoPath);
  if (items) {
    await assertFoodsVisible(
      userId,
      items.map(i => i.foodId).filter((v): v is string => !!v),
    );
  }

  return db.transaction(async tx => {
    const [meal] = await tx
      .update(mealLogs)
      .set({ ...fields, updatedAt: new Date() })
      .where(and(eq(mealLogs.id, mealId), eq(mealLogs.userId, userId)))
      .returning(mealColumns);
    if (!meal) throw new AppError(404, 'NOT_FOUND', 'Meal not found');
    // The items were left as they are: they are read with the meal.
    if (!items) return getMeal(userId, mealId, tx);

    await tx.delete(mealLogItems).where(and(eq(mealLogItems.mealLogId, mealId), eq(mealLogItems.userId, userId)));
    const own = (await insertItems(tx, userId, [{ mealLogId: mealId, items }])).get(mealId) ?? [];
    return { ...meal, totals: sumTotals(own), items: own };
  });
}

/** Hard delete; items go with the meal. */
export async function deleteMeal(userId: string, mealId: string) {
  const deleted = await db
    .delete(mealLogs)
    .where(and(eq(mealLogs.id, mealId), eq(mealLogs.userId, userId)))
    .returning({ id: mealLogs.id });
  if (deleted.length === 0) throw new AppError(404, 'NOT_FOUND', 'Meal not found');
}

export async function setMealFavorite(userId: string, mealId: string, isFavorite: boolean) {
  const updated = await db
    .update(mealLogs)
    .set({ isFavorite })
    .where(and(eq(mealLogs.id, mealId), eq(mealLogs.userId, userId)))
    .returning({ id: mealLogs.id });
  if (updated.length === 0) throw new AppError(404, 'NOT_FOUND', 'Meal not found');
  return { isFavorite };
}

/** Favourite meals, most recently logged first: for one-tap re-logging. */
export async function listFavoriteMeals(userId: string, limit: number) {
  const newest = db
    .select({ id: mealLogs.id })
    .from(mealLogs)
    .where(and(eq(mealLogs.userId, userId), eq(mealLogs.isFavorite, true)))
    .orderBy(desc(mealLogs.loggedAt), desc(mealLogs.id))
    .limit(limit);
  const meals = await loadMeals(userId, inArray(mealLogs.id, newest));
  return meals.reverse();
}

/** Copy a past meal, by default to today under the same meal type. */
export async function relogMeal(userId: string, mealId: string, opts: { logDate?: string; mealType?: MealType }) {
  const source = await getMeal(userId, mealId);
  return createMeal(userId, {
    mealType: opts.mealType ?? source.mealType,
    logDate: opts.logDate,
    inputMethod: 'manual',
    title: source.title,
    remarks: source.remarks,
    items: source.items.map(({ id, ...item }) => item),
  });
}

/** Most recent distinct meals (same title and items count once), newest first: for one-tap re-logging. */
export async function listRecentMeals(userId: string, limit: number) {
  // More than are wanted, because the same meal logged several times counts once.
  const latest = db
    .select({ id: mealLogs.id })
    .from(mealLogs)
    .where(eq(mealLogs.userId, userId))
    .orderBy(desc(mealLogs.loggedAt))
    .limit(limit * 4);
  const meals = await loadMeals(userId, inArray(mealLogs.id, latest));

  const seen = new Set<string>();
  const distinct = [];
  for (const meal of meals.reverse()) {
    const signature = [meal.title ?? '', ...meal.items.map(i => [i.name, i.quantity, i.unit].join('|'))]
      .join(';')
      .toLowerCase();
    if (seen.has(signature)) continue;
    seen.add(signature);
    distinct.push(meal);
    if (distinct.length === limit) break;
  }
  return distinct;
}
