import { and, asc, eq, gte, isNotNull, lte, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { dailyPicks, favoriteFoods, featureFlags, foods } from '../../db/schema';
import { cached, forget } from '../../lib/cache';
import { AppError } from '../../lib/errors';
import { catalogueFoods, foodColumns, rated, SHARED_FOR_MS, visibleTo } from './foodService';

// Meal of the day and product of the day, and the switches for parts of the app. Both are
// set in the control panel and read by the app.

export const PICK_KINDS = ['meal', 'product'] as const;
export type PickKind = (typeof PICK_KINDS)[number];

/** Parts of the app the team can switch off from the control panel. A key with no row in the table is on. */
export const FEATURE_KEYS = ['meal_of_the_day', 'product_of_the_day', 'food_ratings', 'meal_ideas'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/** Shelves a snack is picked from when nothing is scheduled: things eaten as they are. */
const SNACK_SHELVES = ['snacks', 'biscuits', 'dairy', 'breakfast', 'drinks', 'bakery'];
const MIN_AUTO_PRODUCT_SCORE = 3.5;
const MIN_AUTO_MEAL_STARS = 4;

/** The same number for the same day, so everyone gets the same automatic pick all day. */
function dayNumber(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

/** A well rated food for a day nobody scheduled: a dish for "meal", a packaged snack for "product". */
function automaticPick(kind: PickKind, date: string) {
  // The same food for everyone all day: worked out once and kept.
  return cached(`foods:autopick:${kind}:${date}`, SHARED_FOR_MS, () => chooseAutomaticPick(kind, date));
}

async function chooseAutomaticPick(kind: PickKind, date: string) {
  if (kind === 'meal') {
    // Dishes marked for a meal are a few hundred rows: rated here, where the stars are known.
    const dishes = (await catalogueFoods(and(isNotNull(foods.ratingScore), sql`cardinality(${foods.mealTypes}) > 0`), { orderBy: [asc(foods.id)] })).filter(
      f => (f.rating?.stars ?? 0) >= MIN_AUTO_MEAL_STARS,
    );
    // A pick with a photo looks better on the card; fall back to any when none has one.
    const withPhoto = dishes.filter(f => f.imageUrl);
    const pool = withPhoto.length ? withPhoto : dishes;
    return pool.length ? pool[dayNumber(date) % pool.length] : null;
  }

  // Thousands of products qualify, so the database counts them and hands over the one for the
  // day, in one statement. A pick with a photo looks better on the card: the ones without are
  // only considered when none has one.
  const shelves = sql.join(SNACK_SHELVES.map(shelf => sql`${shelf}`), sql`, `);
  const chosen = sql`(
    with pool as (
      select p.id, p.image_url is not null as has_photo
      from foods p
      where p.owner_user_id is null and p.barcode is not null and p.category in (${shelves}) and p.rating_score >= ${MIN_AUTO_PRODUCT_SCORE}
    ),
    kept as (select id from pool where has_photo = (select bool_or(has_photo) from pool))
    select id from kept
    order by id
    offset (${dayNumber(date)}::bigint % nullif((select count(*) from kept), 0))
    limit 1
  )`;
  return (await catalogueFoods(eq(foods.id, chosen), { limit: 1 }))[0] ?? null;
}

/** What the team scheduled for a day, each with its food: one statement for both kinds. */
async function scheduledPicks(userId: string, date: string) {
  const rows = await db
    .select({ kind: dailyPicks.kind, note: dailyPicks.note, videoUrl: dailyPicks.videoUrl, buyUrl: dailyPicks.buyUrl, food: foodColumns(userId) })
    .from(dailyPicks)
    .innerJoin(foods, eq(foods.id, dailyPicks.foodId))
    .leftJoin(favoriteFoods, and(eq(favoriteFoods.foodId, foods.id), eq(favoriteFoods.userId, userId)))
    .where(and(eq(dailyPicks.pickDate, date), visibleTo(userId)));
  return new Map(rows.map(r => [r.kind, { food: rated(r.food), note: r.note, videoUrl: r.videoUrl, buyUrl: r.buyUrl, scheduled: true }]));
}

/**
 * What the app shows for a day. A pick whose feature is switched off is null.
 * `known` is the switches when the caller has just read them.
 */
export async function getPicks(userId: string, date: string, known?: Record<FeatureKey, boolean>) {
  const [features, scheduled] = await Promise.all([known ?? getFeatures(), scheduledPicks(userId, date)]);
  // A day nobody scheduled gets a well rated food picked for it.
  const pickFor = async (kind: PickKind) => {
    const food = scheduled.get(kind) ? null : await automaticPick(kind, date);
    return scheduled.get(kind) ?? (food ? { food, note: null, videoUrl: null, buyUrl: null, scheduled: false } : null);
  };
  const [meal, product] = await Promise.all([
    features.meal_of_the_day ? pickFor('meal') : null,
    features.product_of_the_day ? pickFor('product') : null,
  ]);
  return { date, meal, product };
}

/** How long the app's view of the switches is kept in memory: a switch takes this long, at most, to reach every phone's next request. */
const FEATURES_FOR_MS = 60_000;

/** The switches as the app is told them: kept for a minute, as every opening of the app asks. */
export function getFeatures(): Promise<Record<FeatureKey, boolean>> {
  return cached('features', FEATURES_FOR_MS, readFeatures);
}

/** The switches as they are in the database right now: what the control panel shows. */
export async function readFeatures(): Promise<Record<FeatureKey, boolean>> {
  const rows = await db.select().from(featureFlags);
  const stored = new Map(rows.map(r => [r.key, r.enabled]));
  return Object.fromEntries(FEATURE_KEYS.map(key => [key, stored.get(key) ?? true])) as Record<FeatureKey, boolean>;
}

export async function setFeature(key: FeatureKey, enabled: boolean) {
  await db.insert(featureFlags).values({ key, enabled }).onConflictDoUpdate({ target: featureFlags.key, set: { enabled, updatedAt: new Date() } });
  forget('features');
  return readFeatures();
}

// ── scheduling, for the control panel ──

export async function listPicks(from: string, to: string) {
  return db
    .select({
      id: dailyPicks.id,
      kind: dailyPicks.kind,
      date: dailyPicks.pickDate,
      note: dailyPicks.note,
      videoUrl: dailyPicks.videoUrl,
      buyUrl: dailyPicks.buyUrl,
      foodId: foods.id,
      name: foods.name,
      brand: foods.brand,
      imageUrl: foods.imageUrl,
    })
    .from(dailyPicks)
    .innerJoin(foods, eq(foods.id, dailyPicks.foodId))
    .where(and(gte(dailyPicks.pickDate, from), lte(dailyPicks.pickDate, to)))
    .orderBy(dailyPicks.pickDate, dailyPicks.kind);
}

/** Schedules a food for a day, replacing what was there. Only foods everyone can see can be picked. */
export async function setPick(input: { kind: PickKind; date: string; foodId: string; note?: string | null; videoUrl?: string | null; buyUrl?: string | null }) {
  const [food] = await db.select({ ownerUserId: foods.ownerUserId }).from(foods).where(eq(foods.id, input.foodId)).limit(1);
  if (!food || food.ownerUserId !== null) throw new AppError(400, 'VALIDATION_ERROR', 'Pick a food from the shared catalogue');
  const note = input.note?.trim() || null;
  const videoUrl = input.videoUrl?.trim() || null;
  const buyUrl = input.buyUrl?.trim() || null;
  await db
    .insert(dailyPicks)
    .values({ kind: input.kind, pickDate: input.date, foodId: input.foodId, note, videoUrl, buyUrl })
    .onConflictDoUpdate({ target: [dailyPicks.kind, dailyPicks.pickDate], set: { foodId: input.foodId, note, videoUrl, buyUrl } });
}

export async function deletePick(kind: PickKind, date: string) {
  await db.delete(dailyPicks).where(and(eq(dailyPicks.kind, kind), eq(dailyPicks.pickDate, date)));
}
