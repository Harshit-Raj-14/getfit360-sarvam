import { randomUUID } from 'crypto';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, ne, not, or, type SQL, sql } from 'drizzle-orm';
import { db, Executor } from '../../db/client';
import { favoriteFoods, foodPhotos, foods, mealLogItems } from '../../db/schema';
import { cached } from '../../lib/cache';
import { AppError } from '../../lib/errors';
import { env } from '../../lib/env';
import { logger } from '../../lib/logger';
import { sendMail } from '../../lib/mailer';
import { lookupBarcode, PRODUCT_CATEGORIES, type Product, type ProductCategory } from '../../lib/productLookup';
import { healthRating, ratingScoreOf } from '../../lib/rating';
import { typicalServing } from '../../lib/servings';
import { decodeImage } from '../../lib/community';
import { communityImages } from '../../lib/storage/communityImages';

export type FoodInput = Pick<
  typeof foods.$inferInsert,
  | 'name'
  | 'brand'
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
>;

export const foodColumns = (userId: string) => ({
  id: foods.id,
  source: foods.source,
  isOwn: sql<boolean>`${foods.ownerUserId} = ${userId}`.mapWith(Boolean),
  name: foods.name,
  brand: foods.brand,
  servingQty: foods.servingQty,
  servingUnit: foods.servingUnit,
  servingGrams: foods.servingGrams,
  caloriesKcal: foods.caloriesKcal,
  proteinG: foods.proteinG,
  carbsG: foods.carbsG,
  fatG: foods.fatG,
  sugarG: foods.sugarG,
  fiberG: foods.fiberG,
  sodiumMg: foods.sodiumMg,
  saturatedFatG: foods.saturatedFatG,
  isBeverage: foods.isBeverage,
  fruitVegPct: foods.fruitVegPct,
  nutriGrade: foods.nutriGrade,
  // For the rating: the product database's Nutri-Score scale, and E-numbers for sweeteners in a drink.
  nutriKind: foods.nutriKind,
  additives: foods.additives,
  category: foods.category,
  novaGroup: foods.novaGroup,
  mealTypes: foods.mealTypes,
  dietType: foods.dietType,
  allergens: foods.allergens,
  isEasy: foods.isEasy,
  prepMinutes: foods.prepMinutes,
  imageUrl: foods.imageUrl,
  imageCredit: foods.imageCredit,
  aiSources: foods.aiSources,
  barcode: foods.barcode,
  isVerified: foods.isVerified,
  isFeatured: foods.isFeatured,
  isFavorite: sql<boolean>`${favoriteFoods.foodId} is not null`.mapWith(Boolean),
});

/** Adds the health rating: the product database's grade, or one worked out from the nutrients. */
export const rated = <T extends Parameters<typeof healthRating>[0] & Parameters<typeof typicalServing>[0]>(food: T) => ({
  ...food,
  rating: healthRating(food),
  typicalServing: typicalServing(food),
});

/** System foods plus the user's own. */
export const visibleTo = (userId: string) => or(isNull(foods.ownerUserId), eq(foods.ownerUserId, userId));

function selectFoods(userId: string, ex: Executor = db) {
  return ex
    .select(foodColumns(userId))
    .from(foods)
    .leftJoin(favoriteFoods, and(eq(favoriteFoods.foodId, foods.id), eq(favoriteFoods.userId, userId)));
}

const escapeLike = (term: string) => term.replace(/[\\%_]/g, '\\$&');
/** Name or brand contains the term. */
const matches = (term: string) =>
  or(sql`${foods.name} ilike ${`%${escapeLike(term)}%`}`, sql`${foods.brand} ilike ${`%${escapeLike(term)}%`}`);

export async function searchFoods(userId: string, opts: { search?: string; limit: number }) {
  const term = opts.search?.trim();
  if (!term) {
    // No search term: the user's own foods first, then everyday foods, then packaged products.
    const rows = await selectFoods(userId)
      .where(visibleTo(userId))
      .orderBy(sql`${foods.ownerUserId} is null`, sql`${foods.barcode} is not null`, foods.name)
      .limit(opts.limit);
    return rows.map(rated);
  }

  const rows = await selectFoods(userId)
    .where(and(visibleTo(userId), matches(term)))
    // names starting with the term first, everyday foods before packaged products, then shorter (closer) names
    .orderBy(
      sql`${foods.name} ilike ${`${escapeLike(term)}%`} desc`,
      sql`${foods.barcode} is not null`,
      sql`length(${foods.name})`,
      foods.name,
    )
    .limit(opts.limit);
  return rows.map(rated);
}

// Each food's score is stored with it (foods.rating_score, set whenever the food is saved), so
// ranking, counting and filtering happen in the database and only the page asked for is read.
// Nothing is kept in the server's memory between requests.
const catalogueColumns = (({ isOwn, isFavorite, ...columns }) => columns)(foodColumns(''));
const isRated = isNotNull(foods.ratingScore);
const count = sql<number>`count(*)`.mapWith(Number);

/** Foods from the shared catalogue (never a user's own), each with its rating. */
export async function catalogueFoods(where: SQL | undefined, opts: { orderBy?: SQL[]; limit?: number; offset?: number } = {}) {
  let query = db
    .select(catalogueColumns)
    .from(foods)
    .where(and(isNull(foods.ownerUserId), where))
    .orderBy(...(opts.orderBy ?? [asc(foods.name)]))
    .$dynamic();
  if (opts.limit !== undefined) query = query.limit(opts.limit);
  if (opts.offset) query = query.offset(opts.offset);
  return (await query).map(food => ({ ...rated(food), isOwn: false, isFavorite: false }));
}

export const countCatalogueFoods = async (where: SQL | undefined) =>
  (await db.select({ count }).from(foods).where(and(isNull(foods.ownerUserId), where)))[0].count;

/** Works out a food's score again and stores it. Called after anything that can change it. */
export async function storeRating(foodId: string) {
  const [food] = await db.select(catalogueColumns).from(foods).where(eq(foods.id, foodId)).limit(1);
  if (food) await db.update(foods).set({ ratingScore: ratingScoreOf(food) }).where(eq(foods.id, foodId));
}

/**
 * Foods ranked by health rating: the ratings section. Only foods with a known weight can
 * be rated. `kind` narrows it to packaged products (they have a barcode) or everyday foods,
 * `category` to one shelf of packaged products.
 */
export async function listRatings(
  userId: string,
  opts: {
    search?: string;
    order: 'best' | 'worst';
    kind: 'all' | 'packaged' | 'basic';
    category?: ProductCategory;
    limit: number;
    offset: number;
  },
) {
  const term = opts.search?.trim();
  const where = and(
    visibleTo(userId),
    isRated,
    // A product the team added from a brand's own label may have no barcode yet; it is still a pack.
    opts.kind === 'packaged'
      ? or(isNotNull(foods.barcode), foods.isFeatured)
      : opts.kind === 'basic'
        ? and(isNull(foods.barcode), not(foods.isFeatured))
        : undefined,
    opts.category ? eq(foods.category, opts.category) : undefined,
    term ? matches(term) : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    selectFoods(userId)
      .where(where)
      // The products the team collected itself come before the rest of the catalogue.
      .orderBy(desc(foods.isFeatured), opts.order === 'best' ? desc(foods.ratingScore) : asc(foods.ratingScore), foods.name, foods.id)
      .limit(opts.limit)
      .offset(opts.offset),
    db.select({ total: count }).from(foods).where(where),
  ]);
  return { total, foods: rows.map(rated) };
}

/**
 * How long an answer that is the same for every user is kept in memory (see lib/cache.ts).
 * A change the team makes in the control panel shows in the app within this time.
 */
export const SHARED_FOR_MS = 10 * 60_000;

const TILE_PHOTOS = 2;

/**
 * The shelves of packaged products that have rated products on them, with how many, and a
 * couple of pack photos from each shelf for its tile.
 */
export function listCategories() {
  return cached('foods:categories', SHARED_FOR_MS, readCategories);
}

async function readCategories() {
  const [rows, photos] = await Promise.all([
    db
      .select({ category: foods.category, count })
      .from(foods)
      .where(and(isNull(foods.ownerUserId), isRated, isNotNull(foods.category)))
      .groupBy(foods.category),
    // The best rated products with a photo: the same ones each time, so the tiles do not change between visits.
    db.execute<{ category: string; image_url: string }>(sql`
      select category, image_url from (
        select category, image_url, row_number() over (partition by category order by rating_score desc, name, id) as n
        from foods
        where owner_user_id is null and category is not null and rating_score is not null and image_url is not null
      ) ranked
      where n <= ${TILE_PHOTOS}`),
  ]);
  const counts = new Map(rows.map(r => [r.category, r.count]));
  const images = new Map<string, string[]>();
  for (const photo of photos) images.set(photo.category, [...(images.get(photo.category) ?? []), photo.image_url]);
  return PRODUCT_CATEGORIES.filter(category => counts.has(category)).map(category => ({
    category,
    count: counts.get(category)!,
    images: images.get(category) ?? [],
  }));
}

const DETAILS_TIMEOUT_MS = 5_000;
const MAX_ALTERNATIVES = 8;

/**
 * What is in a packaged product beyond its nutrients: ingredients, additives, how processed
 * it is and its shelf. Fetched from the product database the first time someone opens the
 * product and kept. If the product database cannot be reached, what is stored is returned
 * and the next visit tries again.
 */
async function productDetails(
  food: Awaited<ReturnType<typeof getFood>>,
  stored: { additives: string[] | null; ingredients: string | null; checkedAt: Date | null },
) {
  const known = {
    category: food.category,
    novaGroup: food.novaGroup,
    additives: stored.additives,
    ingredients: stored.ingredients,
    dietType: food.dietType,
    allergens: food.allergens,
  };
  if (!food.barcode || food.source !== 'system' || stored.checkedAt) return known;

  let product;
  try {
    product = await lookupBarcode(food.barcode, DETAILS_TIMEOUT_MS);
  } catch (err) {
    logger.warn({ err, barcode: food.barcode }, 'Product details lookup failed');
    return known;
  }
  const details = {
    category: product?.category ?? known.category,
    novaGroup: product?.novaGroup ?? known.novaGroup,
    additives: product?.additives ?? known.additives,
    ingredients: product?.ingredients ?? known.ingredients,
    // The veg or non-veg mark, for products saved before it was read.
    dietType: known.dietType ?? product?.dietType ?? null,
    allergens: known.allergens ?? product?.allergens ?? null,
  };
  // What the rating needs from the product database, for products saved before it was read.
  const forRating = product?.nutriKind
    ? { nutriKind: product.nutriKind, isBeverage: product.isBeverage, fruitVegPct: food.fruitVegPct ?? product.fruitVegPct }
    : {};
  const ratingScore = ratingScoreOf({ ...food, ...details, ...forRating });
  await db
    .update(foods)
    .set({ ...details, ...forRating, ratingScore, detailsCheckedAt: new Date() })
    .where(eq(foods.id, food.id));
  return { ...details, ...forRating };
}

/**
 * Everything the rating page of one food shows: the food with its product details, and
 * better rated products from the same shelf, best first. A food that is not rated gets the
 * best of its shelf instead. `isCategoryBest` is true when nothing on the shelf beats it.
 */
export async function getFoodRating(userId: string, foodId: string) {
  // The food and what is on record about the product, in one read.
  const [row] = await db
    .select({
      food: foodColumns(userId),
      additives: foods.additives,
      ingredients: foods.ingredients,
      checkedAt: foods.detailsCheckedAt,
      // The rest of the shelf: the other rated products of the same category.
      shelfCount: sql<number>`(
        select count(*)::int from foods shelf
        where shelf.owner_user_id is null and shelf.rating_score is not null
          and shelf.category = ${foods.category} and shelf.id <> ${foods.id}
      )`,
    })
    .from(foods)
    .leftJoin(favoriteFoods, and(eq(favoriteFoods.foodId, foods.id), eq(favoriteFoods.userId, userId)))
    .where(and(eq(foods.id, foodId), visibleTo(userId)))
    .limit(1);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Food not found');
  const { food: read, shelfCount: countedShelf, ...stored } = row;
  const found = rated(read);
  // Rated again with the product's details: its ingredients can show sweeteners in a drink.
  const food = rated({ ...read, ...(await productDetails(found, stored)) });
  const score = food.rating?.score ?? -1;
  // The rest of the shelf: rated products of the same category.
  const shelf = food.category ? and(isRated, eq(foods.category, food.category), ne(foods.id, food.id)) : null;
  // A product whose shelf was only just learnt from the product database is counted now.
  const shelfCount = !shelf ? 0 : food.category === found.category ? countedShelf : await countCatalogueFoods(shelf);
  const better = shelf
    ? // More than are shown, because pack sizes of one product are folded together below.
      await catalogueFoods(and(shelf, gt(foods.ratingScore, score)), {
        orderBy: [desc(foods.ratingScore), asc(foods.name)],
        limit: MAX_ALTERNATIVES * 6,
      })
    : [];

  // The same product is often listed in several pack sizes; one of each is enough.
  const seen = new Set([`${food.brand ?? ''}|${food.name}`.toLowerCase()]);
  const alternatives = better
    .filter(f => {
      const key = `${f.brand ?? ''}|${f.name}`.toLowerCase();
      return !seen.has(key) && !!seen.add(key);
    })
    .slice(0, MAX_ALTERNATIVES);

  return {
    food,
    alternatives,
    categoryCount: shelfCount + (food.category ? 1 : 0),
    isCategoryBest: !!food.rating && shelfCount > 0 && better.length === 0,
  };
}

// Which dishes a way of eating allows: someone who eats eggs can also have vegetarian and vegan dishes.
const DIET_ALLOWS: Record<string, string[]> = {
  vegan: ['vegan'],
  veg: ['vegan', 'veg'],
  egg: ['vegan', 'veg', 'egg'],
  nonveg: ['vegan', 'veg', 'egg', 'nonveg'],
};
const MIN_IDEA_STARS = 4;

/**
 * "What to eat?": everyday dishes for a meal that rate four stars or more, best rated first
 * and, within a rating, the ones with more protein. Optionally only the quick ones, and only
 * what a diet allows.
 */
export function listIdeas(opts: { mealType: string; easy: boolean; diet?: string }) {
  return cached(`foods:ideas:${opts.mealType}:${opts.easy}:${opts.diet ?? ''}`, SHARED_FOR_MS, () => readIdeas(opts));
}

async function readIdeas(opts: { mealType: string; easy: boolean; diet?: string }) {
  const allowed = opts.diet ? DIET_ALLOWS[opts.diet] : null;
  // Only dishes marked for a meal are ideas: a few hundred rows, rated here.
  const dishes = await catalogueFoods(
    and(
      isRated,
      sql`${opts.mealType} = any(${foods.mealTypes})`,
      opts.easy ? eq(foods.isEasy, true) : undefined,
      allowed ? inArray(foods.dietType, allowed) : undefined,
    ),
  );
  return dishes
    .filter(f => f.rating !== null && f.rating.stars >= MIN_IDEA_STARS)
    .sort((a, b) => b.rating!.score - a.rating!.score || b.proteinG - a.proteinG || a.name.localeCompare(b.name));
}

/**
 * A packaged product by its barcode. Products not seen before are fetched from the
 * product database and kept as system foods, so the next scan is instant for everyone.
 */
export async function getFoodByBarcode(userId: string, barcode: string) {
  const find = async () => {
    const [food] = await selectFoods(userId)
      .where(and(eq(foods.barcode, barcode), visibleTo(userId)))
      .limit(1);
    return food ? rated(food) : null;
  };

  const known = await find();
  if (known) {
    // Saved before the pack's veg or non-veg mark and allergens were read: read them now, so the user is warned.
    // (One the AI found on the web is not in the product database, so it is not asked.)
    if ((known.dietType == null || known.allergens == null) && known.source === 'system' && !known.aiSources) return { ...known, ...(await fillLabels(known, barcode)) };
    return known;
  }

  let product;
  try {
    product = await lookupBarcode(barcode);
  } catch (err) {
    logger.warn({ err, barcode }, 'Product lookup failed');
    throw new AppError(502, 'PRODUCT_LOOKUP_FAILED', 'The product database could not be reached. Try again');
  }
  if (!product) throw new AppError(404, 'NOT_FOUND', 'This product is not in the product database yet');
  return saveProduct(userId, product);
}

/**
 * Adds a product found for a barcode to the shared catalogue, rated, so the next scan finds
 * it at once, and returns it as that user sees it. `aiSources` marks one the AI found on the
 * web. If the barcode was added meanwhile (two people scanning the same new pack), that one
 * is kept and returned.
 */
export async function saveProduct(userId: string, product: Product, aiSources?: string[]) {
  const find = () =>
    selectFoods(userId)
      .where(and(eq(foods.barcode, product.barcode), visibleTo(userId)))
      .limit(1);
  const [already] = await find();
  if (!already) {
    await db.insert(foods).values({
      ...product,
      ratingScore: ratingScoreOf(product),
      source: 'system',
      isVerified: false,
      detailsCheckedAt: new Date(),
      aiSources: aiSources ?? null,
    });
  }
  return rated((already ?? (await find())[0])!);
}

// Products whose labels (veg or non-veg mark, allergens) were looked for since this server
// started: one look each, as many packs carry no such information.
const labelsChecked = new Set<string>();

/**
 * Reads a saved product's veg or non-veg mark and allergens from the product database, for
 * products saved before these were read. What is already on record is kept.
 */
async function fillLabels(food: { id: string; dietType: string | null; allergens: string[] | null }, barcode: string) {
  const kept = { dietType: food.dietType, allergens: food.allergens };
  if (labelsChecked.has(barcode)) return kept;
  labelsChecked.add(barcode);
  try {
    const product = await lookupBarcode(barcode, DETAILS_TIMEOUT_MS);
    const labels = { dietType: kept.dietType ?? product?.dietType ?? null, allergens: kept.allergens ?? product?.allergens ?? null };
    if (labels.dietType !== kept.dietType || labels.allergens !== kept.allergens) await db.update(foods).set(labels).where(eq(foods.id, food.id));
    return labels;
  } catch (err) {
    logger.warn({ err, barcode }, 'Product labels lookup failed');
    return kept;
  }
}

// Barcodes already asked for since this server started, so one missing product that many
// people scan sends one email, not hundreds.
const requestedBarcodes = new Set<string>();

/**
 * A user scanned a pack we do not have and asked for it to be added. Products are only ever
 * added by the team, so this sends the team an email with the barcode and does not touch
 * the foods table.
 */
export async function requestProduct(user: { id: string; email: string | null; phone: string | null }, barcode: string) {
  const [known] = await db.select({ id: foods.id }).from(foods).where(eq(foods.barcode, barcode)).limit(1);
  if (known || requestedBarcodes.has(barcode)) return { requested: true };

  const to = env.PRODUCT_REQUEST_EMAIL ?? env.SMTP_USER;
  if (!to) throw new AppError(503, 'EMAIL_NOT_CONFIGURED', 'We could not send your request. Try again later');
  const who = user.email ?? user.phone ?? user.id;
  const lines = [
    `Barcode: ${barcode}`,
    `Asked for by: ${who}`,
    `When: ${new Date().toISOString()}`,
    `Open Food Facts: https://world.openfoodfacts.org/product/${barcode}`,
  ];
  await sendMail({
    to,
    subject: `Product request: barcode ${barcode}`,
    text: `A user scanned a product that is not in the database and asked for it to be added.\n\n${lines.join('\n')}`,
    html: `<p>A user scanned a product that is not in the database and asked for it to be added.</p><p>${lines.join('<br>')}</p>`,
  });
  requestedBarcodes.add(barcode);
  return { requested: true };
}

const MAX_PHOTOS_A_DAY = 10;

/** Whether this user has a photo of this food waiting to be looked at. */
export async function hasPendingPhoto(userId: string, foodId: string) {
  const [row] = await db
    .select({ id: foodPhotos.id })
    .from(foodPhotos)
    .where(and(eq(foodPhotos.foodId, foodId), eq(foodPhotos.userId, userId), eq(foodPhotos.status, 'pending')))
    .limit(1);
  return !!row;
}

/**
 * A user sends in a photo for a food that has none. It is kept and the team is emailed; the
 * food itself is not touched until someone on the team approves the photo
 * (npm run photos -- approve <id>). Answers with how many photos this user has sent so far,
 * for the thank-you.
 */
export async function contributePhoto(user: { id: string; email: string | null; phone: string | null }, foodId: string, imageBase64: string) {
  const [food] = await db
    .select({ id: foods.id, name: foods.name, brand: foods.brand, barcode: foods.barcode, imageUrl: foods.imageUrl })
    .from(foods)
    .where(and(eq(foods.id, foodId), isNull(foods.ownerUserId)))
    .limit(1);
  if (!food) throw new AppError(404, 'NOT_FOUND', 'Food not found');
  if (food.imageUrl) throw new AppError(409, 'HAS_PHOTO', 'This food already has a photo');
  if (await hasPendingPhoto(user.id, foodId)) throw new AppError(409, 'PHOTO_PENDING', 'You have already sent a photo for this. Our team is looking at it');

  const [{ today }] = await db
    .select({ today: count })
    .from(foodPhotos)
    .where(and(eq(foodPhotos.userId, user.id), gt(foodPhotos.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000))));
  if (today >= MAX_PHOTOS_A_DAY) throw new AppError(429, 'TOO_MANY_PHOTOS', `You can send ${MAX_PHOTOS_A_DAY} photos a day. Try again tomorrow.`);

  const image = decodeImage(imageBase64);
  // The file first, then the row: a request that is cut short leaves at most a stray file,
  // never a photo on the team's list with no picture behind it.
  const row = { id: randomUUID() };
  const imagePath = `food-photos/${foodId}/${row.id}.${image.extension}`;
  await communityImages.upload(imagePath, image.data, image.contentType);
  try {
    await db.insert(foodPhotos).values({ id: row.id, foodId, userId: user.id, imagePath });
  } catch (err) {
    await communityImages.remove(imagePath);
    throw err;
  }
  const [{ total }] = await db.select({ total: count }).from(foodPhotos).where(eq(foodPhotos.userId, user.id));

  // The team hears about it by email, as it does about a missing barcode. A photo that is
  // stored but could not be announced is still found by `npm run photos -- list`.
  const to = env.PRODUCT_REQUEST_EMAIL ?? env.SMTP_USER;
  if (to) {
    const lines = [
      `Food: ${food.brand ? `${food.brand} ` : ''}${food.name}`,
      `Barcode: ${food.barcode ?? 'none'}`,
      `Photo: ${communityImages.publicUrl(imagePath)}`,
      `Sent by: ${user.email ?? user.phone ?? user.id} (their photo number ${total})`,
      `To use it or turn it down: open the control panel (${env.PUBLIC_URL ?? ''}/panel) and go to "Photos from users".`,
    ];
    try {
      await sendMail({
        to,
        subject: `Photo sent in: ${food.name}`,
        text: `A user sent a photo for a food that has none.\n\n${lines.join('\n')}`,
        html: `<p>A user sent a photo for a food that has none.</p><p>${lines.join('<br>')}</p>`,
      });
    } catch (err) {
      logger.warn({ err, photoId: row.id }, 'Photo email was not sent');
    }
  }
  return { id: row.id, contributions: total };
}

export async function getFood(userId: string, foodId: string, ex: Executor = db) {
  const [food] = await selectFoods(userId, ex)
    .where(and(eq(foods.id, foodId), visibleTo(userId)))
    .limit(1);
  if (!food) throw new AppError(404, 'NOT_FOUND', 'Food not found');
  return rated(food);
}

export async function createFood(userId: string, input: FoodInput) {
  const [row] = await db
    .insert(foods)
    .values({ ...input, ratingScore: ratingScoreOf(input), ownerUserId: userId, source: 'user' })
    .returning({ id: foods.id });
  return getFood(userId, row.id);
}

/** A food the user can see with exactly this name, ignoring case; their own first. */
export async function findFoodByName(userId: string, name: string) {
  const [food] = await selectFoods(userId)
    .where(and(visibleTo(userId), sql`lower(${foods.name}) = ${name.trim().toLowerCase()}`))
    .orderBy(sql`${foods.ownerUserId} is null`)
    .limit(1);
  return food ? rated(food) : null;
}

/** Adds a food everyone can see: an everyday food or dish worked out by the AI from its name. */
export async function addCatalogueFood(userId: string, input: FoodInput & { fruitVegPct?: number | null }) {
  const [row] = await db
    .insert(foods)
    .values({ ...input, ratingScore: ratingScoreOf(input), source: 'system', isVerified: false })
    .returning({ id: foods.id });
  return getFood(userId, row.id);
}

export async function updateFood(userId: string, foodId: string, input: Partial<FoodInput>) {
  if (Object.keys(input).length > 0) {
    const updated = await db
      .update(foods)
      .set(input)
      .where(and(eq(foods.id, foodId), eq(foods.ownerUserId, userId)))
      .returning({ id: foods.id });
    if (updated.length === 0) throw new AppError(404, 'NOT_FOUND', 'Food not found');
    await storeRating(foodId);
  }
  return getFood(userId, foodId);
}

/** Logged meals keep their own copy of the nutrients, so history is unaffected. */
export async function deleteFood(userId: string, foodId: string) {
  const deleted = await db
    .delete(foods)
    .where(and(eq(foods.id, foodId), eq(foods.ownerUserId, userId)))
    .returning({ id: foods.id });
  if (deleted.length === 0) throw new AppError(404, 'NOT_FOUND', 'Food not found');
}

export async function listFavorites(userId: string) {
  const rows = await selectFoods(userId)
    .where(and(visibleTo(userId), sql`${favoriteFoods.foodId} is not null`))
    .orderBy(desc(favoriteFoods.createdAt));
  return rows.map(rated);
}

export async function setFavorite(userId: string, foodId: string, favorite: boolean) {
  // Taking a favourite back needs no look at the food: there is a mark to remove or there is not.
  if (!favorite) {
    await db.delete(favoriteFoods).where(and(eq(favoriteFoods.userId, userId), eq(favoriteFoods.foodId, foodId)));
    return;
  }
  // Marked only when the food is one this user can see, in the one statement.
  const added = await db.execute<{ food_id: string }>(sql`
    insert into ${favoriteFoods} (user_id, food_id)
    select ${userId}::uuid, f.id from ${foods} f
    where f.id = ${foodId}::uuid and (f.owner_user_id is null or f.owner_user_id = ${userId}::uuid)
    on conflict do nothing
    returning food_id`);
  // Nothing added: it was a favourite already, or it is not a food this user can see (which is said).
  if (added.length === 0) await getFood(userId, foodId);
}

/** Foods the user logged most recently, newest first. */
export async function listRecent(userId: string, limit: number) {
  const lastLogged = sql<Date>`max(${mealLogItems.createdAt})`;
  const recent = db
    .select({ foodId: mealLogItems.foodId, lastLogged: lastLogged.as('last_logged') })
    .from(mealLogItems)
    .where(and(eq(mealLogItems.userId, userId), sql`${mealLogItems.foodId} is not null`))
    .groupBy(mealLogItems.foodId)
    .orderBy(desc(lastLogged))
    .limit(limit)
    .as('recent');

  // One statement: the foods last logged, joined to the foods themselves.
  const rows = await selectFoods(userId)
    .innerJoin(recent, eq(recent.foodId, foods.id))
    .where(visibleTo(userId))
    .orderBy(desc(recent.lastLogged));
  return rows.map(rated);
}

/** Throws unless every id is a food this user may reference. */
/** Of these foods, the ones this user can see: the app's own, and the ones they added. */
export async function visibleFoodIds(userId: string, foodIds: string[]): Promise<Set<string>> {
  const unique = [...new Set(foodIds)];
  if (unique.length === 0) return new Set();
  const found = await db
    .select({ id: foods.id })
    .from(foods)
    .where(and(inArray(foods.id, unique), visibleTo(userId)));
  return new Set(found.map(f => f.id));
}

export async function assertFoodsVisible(userId: string, foodIds: string[], ex: Executor = db) {
  const unique = [...new Set(foodIds)];
  if (unique.length === 0) return;
  const found = await ex
    .select({ id: foods.id })
    .from(foods)
    .where(and(inArray(foods.id, unique), visibleTo(userId)));
  if (found.length !== unique.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'One or more foods do not exist');
  }
}
