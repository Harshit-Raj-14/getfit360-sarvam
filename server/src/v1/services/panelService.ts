import { and, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { invalidateAccountState, suspendAccount } from '../../auth/services/accountService';
import { db } from '../../db/client';
import { authEvents, exerciseLogs, foods, mealLogs, nutritionGoals, panelUsers, profiles, profileWholeName, sessions, users, waterLogs, weightLogs } from '../../db/schema';
import { forget } from '../../lib/cache';
import { AppError } from '../../lib/errors';
import { lookupBarcode } from '../../lib/productLookup';
import { healthRating, ratingScoreOf } from '../../lib/rating';
import { storeRating } from './foodService';

// What the control panel does to accounts, the shared catalogue and its own team. Everything
// here is reached only through panelRoutes.ts, which checks the panel user's role first.

const escapeLike = (term: string) => term.replace(/[\\%_]/g, '\\$&');

// ── accounts ──

export async function listUsers(opts: { search?: string; limit: number; offset: number }) {
  const term = opts.search?.trim();
  const like = term ? `%${escapeLike(term)}%` : null;
  return db
    .select({
      id: users.id,
      email: users.email,
      phone: users.phone,
      // The panel shows one name: the whole name when there is one, else the username.
      fullName: sql<string | null>`coalesce(${profileWholeName}, ${profiles.username})`,
      status: profiles.status,
      suspendedBy: profiles.suspendedBy,
      suspensionReason: profiles.suspensionReason,
      onboarded: sql<boolean>`${profiles.onboardingCompletedAt} is not null`.mapWith(Boolean),
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.id, users.id))
    .where(like ? or(sql`${users.email} ilike ${like}`, sql`${users.phone} ilike ${like}`, sql`${profileWholeName} ilike ${like}`, sql`${profiles.username} ilike ${like}`) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(opts.limit)
    .offset(opts.offset);
}

/** Suspends an account (it is signed out everywhere and cannot bring itself back) or lifts a suspension. */
export async function setUserSuspended(userId: string, suspended: boolean, reason: string | null) {
  const [profile] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  if (!profile) throw new AppError(404, 'NOT_FOUND', 'Account not found');

  if (suspended) {
    await suspendAccount(userId, 'admin', reason);
  } else {
    await db
      .update(profiles)
      .set({ status: 'active', suspendedAt: null, suspendedBy: null, suspensionReason: null })
      .where(eq(profiles.id, userId));
    invalidateAccountState(userId);
  }
}

const RECENT_PER_KIND = 15;
const ACTIVITY_SHOWN = 40;

/**
 * One account in full, for helping its owner: who they are, their profile and goal, the
 * phones they are signed in on, and what they did lately across the app, newest first.
 */
export async function getUserDetail(userId: string) {
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      phone: users.phone,
      google: sql<boolean>`${users.googleSub} is not null`.mapWith(Boolean),
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new AppError(404, 'NOT_FOUND', 'Account not found');

  const [profileRows, goalRows, devices, meals, water, exercise, weights, events] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.id, userId)).limit(1),
    db
      .select()
      .from(nutritionGoals)
      .where(and(eq(nutritionGoals.userId, userId), isNull(nutritionGoals.effectiveTo)))
      .limit(1),
    db
      .select({ platform: sessions.platform, deviceModel: sessions.deviceModel, appVersion: sessions.appVersion, method: sessions.method, lastUsedAt: sessions.lastUsedAt })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
      .orderBy(desc(sessions.lastUsedAt))
      .limit(10),
    db
      .select({ at: mealLogs.loggedAt, mealType: mealLogs.mealType, title: mealLogs.title, method: mealLogs.inputMethod })
      .from(mealLogs)
      .where(eq(mealLogs.userId, userId))
      .orderBy(desc(mealLogs.loggedAt))
      .limit(RECENT_PER_KIND),
    db.select({ at: waterLogs.loggedAt, amountMl: waterLogs.amountMl }).from(waterLogs).where(eq(waterLogs.userId, userId)).orderBy(desc(waterLogs.loggedAt)).limit(RECENT_PER_KIND),
    db
      .select({ at: exerciseLogs.loggedAt, name: exerciseLogs.activity, title: exerciseLogs.title, kcal: exerciseLogs.caloriesKcal })
      .from(exerciseLogs)
      .where(eq(exerciseLogs.userId, userId))
      .orderBy(desc(exerciseLogs.loggedAt))
      .limit(RECENT_PER_KIND),
    db.select({ at: weightLogs.createdAt, weightKg: weightLogs.weightKg }).from(weightLogs).where(eq(weightLogs.userId, userId)).orderBy(desc(weightLogs.createdAt)).limit(RECENT_PER_KIND),
    db
      .select({ at: authEvents.createdAt, type: authEvents.type, method: authEvents.method })
      .from(authEvents)
      .where(eq(authEvents.userId, userId))
      .orderBy(desc(authEvents.createdAt))
      .limit(RECENT_PER_KIND),
  ]);

  const activity = [
    ...meals.map(m => ({ at: m.at, kind: 'meal', text: `Logged ${m.mealType}${m.title ? `: ${m.title}` : ''} (${m.method.replace('_', ' ')})` })),
    ...water.map(w => ({ at: w.at, kind: 'water', text: `Drank ${w.amountMl} ml of water` })),
    ...exercise.map(e => ({ at: e.at, kind: 'exercise', text: `${e.title ? `${e.title} (${e.name})` : e.name}, ${Math.round(e.kcal)} kcal burned` })),
    ...weights.map(w => ({ at: w.at, kind: 'weight', text: `Weighed ${w.weightKg} kg` })),
    ...events.map(e => ({ at: e.at, kind: 'account', text: `${e.type.replace(/_/g, ' ')}${e.method ? ` (${e.method})` : ''}` })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, ACTIVITY_SHOWN);

  return { user, profile: profileRows[0] ?? null, goal: goalRows[0] ?? null, devices, activity };
}

// ── the panel's own team ──

export function listTeam() {
  return db.select().from(panelUsers).orderBy(panelUsers.email);
}

/** Adds someone who may then sign in to the panel with that Google address. */
export async function addTeamMember(input: { email: string; name?: string | null; role: string }) {
  const email = input.email.trim().toLowerCase();
  const [existing] = await db.select({ id: panelUsers.id }).from(panelUsers).where(eq(panelUsers.email, email)).limit(1);
  if (existing) throw new AppError(409, 'CONFLICT', 'This person is already on the team');
  const [row] = await db
    .insert(panelUsers)
    .values({ email, name: input.name?.trim() || null, role: input.role })
    .returning();
  return row;
}

/** Changes a role or switches someone off. The panel must always keep one active owner. */
export async function updateTeamMember(id: string, change: { role?: string; isActive?: boolean }) {
  const [member] = await db.select().from(panelUsers).where(eq(panelUsers.id, id)).limit(1);
  if (!member) throw new AppError(404, 'NOT_FOUND', 'Team member not found');
  const losesOwner = member.role === 'owner' && member.isActive && ((change.role !== undefined && change.role !== 'owner') || change.isActive === false);
  if (losesOwner) {
    const owners = await db
      .select({ id: panelUsers.id })
      .from(panelUsers)
      .where(and(eq(panelUsers.role, 'owner'), eq(panelUsers.isActive, true)));
    if (owners.length <= 1) throw new AppError(400, 'VALIDATION_ERROR', 'The panel needs at least one active owner');
  }
  const [row] = await db.update(panelUsers).set(change).where(eq(panelUsers.id, id)).returning();
  return row;
}

// ── catalogue ──

export type CatalogueInput = Pick<
  typeof foods.$inferInsert,
  | 'name'
  | 'brand'
  | 'barcode'
  | 'servingQty'
  | 'servingUnit'
  | 'servingGrams'
  | 'caloriesKcal'
  | 'proteinG'
  | 'carbsG'
  | 'fatG'
  | 'sugarG'
  | 'fiberG'
  | 'sodiumMg'
  | 'saturatedFatG'
  | 'isBeverage'
  | 'fruitVegPct'
  | 'nutriGrade'
  | 'category'
  | 'novaGroup'
  | 'additives'
  | 'ingredients'
  | 'imageUrl'
  | 'mealTypes'
  | 'dietType'
>;

const withRating = <T extends Parameters<typeof healthRating>[0]>(food: T) => ({ ...food, rating: healthRating(food) });

/** The shared catalogue (never a user's own foods), newest changes first, with every stored field. */
export async function listCatalogue(opts: { search?: string; kind: 'all' | 'packaged' | 'basic'; limit: number; offset: number }) {
  const term = opts.search?.trim();
  const like = term ? `%${escapeLike(term)}%` : null;
  const where = and(
    isNull(foods.ownerUserId),
    opts.kind === 'packaged' ? isNotNull(foods.barcode) : opts.kind === 'basic' ? isNull(foods.barcode) : undefined,
    like ? or(sql`${foods.name} ilike ${like}`, sql`${foods.brand} ilike ${like}`, sql`${foods.barcode} ilike ${like}`) : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(foods).where(where).orderBy(desc(foods.updatedAt), foods.name).limit(opts.limit).offset(opts.offset),
    db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(foods).where(where),
  ]);
  return { total, foods: rows.map(withRating) };
}

async function assertBarcodeFree(barcode: string | null | undefined, exceptId?: string) {
  if (!barcode) return;
  const [taken] = await db.select({ id: foods.id }).from(foods).where(eq(foods.barcode, barcode)).limit(1);
  if (taken && taken.id !== exceptId) throw new AppError(409, 'CONFLICT', 'A product with this barcode is already in the catalogue');
}

export async function createCatalogueFood(input: CatalogueInput) {
  await assertBarcodeFree(input.barcode);
  // Typed in by the team from the pack: verified, and no later fetch should overwrite it.
  const [row] = await db
    .insert(foods)
    .values({ ...input, ratingScore: ratingScoreOf(input), source: 'system', isVerified: true, detailsCheckedAt: new Date() })
    .returning();
  forget('foods:');
  return withRating(row);
}

export async function updateCatalogueFood(id: string, input: Partial<CatalogueInput>) {
  await assertBarcodeFree(input.barcode, id);
  // The team's word on whether it is a drink beats the product database's Nutri-Score scale.
  let nutriKind: { nutriKind: null } | Record<string, never> = {};
  if (input.isBeverage !== undefined) {
    const [current] = await db.select({ nutriKind: foods.nutriKind }).from(foods).where(eq(foods.id, id)).limit(1);
    const kindIsDrink = current?.nutriKind === 'drink' || current?.nutriKind === 'water';
    if (current?.nutriKind && kindIsDrink !== input.isBeverage) nutriKind = { nutriKind: null };
  }
  const [row] = await db
    .update(foods)
    .set({ ...input, ...nutriKind, isVerified: true, detailsCheckedAt: new Date() })
    .where(and(eq(foods.id, id), isNull(foods.ownerUserId)))
    .returning();
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Food not found in the shared catalogue');
  await storeRating(id);
  forget('foods:');
  return withRating(row);
}

/** Meals already logged keep their own copy of the nutrients; a scheduled pick of this food goes with it. */
export async function deleteCatalogueFood(id: string) {
  const deleted = await db
    .delete(foods)
    .where(and(eq(foods.id, id), isNull(foods.ownerUserId)))
    .returning({ id: foods.id });
  if (deleted.length === 0) throw new AppError(404, 'NOT_FOUND', 'Food not found in the shared catalogue');
  forget('foods:');
}

/** Adds a product from Open Food Facts by its barcode, for the team to check and correct. */
export async function importByBarcode(barcode: string) {
  await assertBarcodeFree(barcode);
  let product;
  try {
    product = await lookupBarcode(barcode);
  } catch {
    throw new AppError(502, 'PRODUCT_LOOKUP_FAILED', 'Open Food Facts could not be reached. Try again');
  }
  if (!product) throw new AppError(404, 'NOT_FOUND', 'Open Food Facts has no usable record for this barcode. Add the product by hand');
  const [row] = await db
    .insert(foods)
    .values({ ...product, ratingScore: ratingScoreOf(product), source: 'system', isVerified: false, detailsCheckedAt: new Date() })
    .returning();
  return withRating(row);
}
