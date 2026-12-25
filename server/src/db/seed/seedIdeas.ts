// Adds the "What to eat?" meal ideas (healthyIdeas.ts) to the food list, tags the starter
// foods that qualify, and gives each a photo. Safe to run repeatedly: existing ideas are
// updated in place and photos already stored are kept.
// Usage: npm run db:seed:ideas
//
// Photos come from the dish's Wikipedia page (Wikimedia Commons, free licences that ask for
// credit). Each one is copied into the public "food-images" storage bucket, so the app does
// not depend on Wikipedia being reachable, and the page it came from is kept as the credit.

import { and, eq, isNull } from 'drizzle-orm';
import { healthRating } from '../../lib/rating';
import { supabaseAdmin } from '../../lib/supabase';
import { db, sqlClient } from '../client';
import { foods } from '../schema';
import { IDEA_FOODS, IDEA_TAGS } from './healthyIdeas';

const BUCKET = 'food-images';
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const USER_AGENT = 'GetFit360/0.1 (nutrition tracker; seeding dish photos)';
const PHOTO_WIDTH = 480;
const TITLES_PER_REQUEST = 20;

const systemFood = (name: string) => and(isNull(foods.ownerUserId), isNull(foods.barcode), eq(foods.name, name));

/** The lead photo of each Wikipedia page: where to download it, and the page that credits it. */
async function findPhotos(titles: string[]) {
  const found = new Map<string, { url: string; credit: string }>();
  for (let i = 0; i < titles.length; i += TITLES_PER_REQUEST) {
    const query = new URLSearchParams({
      action: 'query',
      titles: titles.slice(i, i + TITLES_PER_REQUEST).join('|'),
      prop: 'pageimages',
      piprop: 'thumbnail|name',
      pithumbsize: String(PHOTO_WIDTH),
      redirects: '1',
      format: 'json',
    });
    const res = await fetch(`${WIKIPEDIA}?${query}`, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) continue;
    const json: any = await res.json();
    // A title can be redirected or normalised; map the answer back to what was asked for.
    const asked = new Map<string, string>();
    for (const step of [...(json.query?.normalized ?? []), ...(json.query?.redirects ?? [])]) {
      asked.set(step.to, asked.get(step.from) ?? step.from);
    }
    for (const page of Object.values<any>(json.query?.pages ?? {})) {
      if (!page.thumbnail?.source || !page.pageimage) continue;
      found.set(asked.get(page.title) ?? page.title, {
        url: page.thumbnail.source,
        credit: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(page.pageimage)}`,
      });
    }
  }
  return found;
}

/** Copies a photo into the bucket and returns its public address, or null if it could not be fetched. */
async function storePhoto(title: string, url: string): Promise<string | null> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) return null;
  const type = res.headers.get('content-type') ?? 'image/jpeg';
  const extension = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
  const path = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.${extension}`;
  const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, Buffer.from(await res.arrayBuffer()), { contentType: type, upsert: true });
  if (error) return null;
  return supabaseAdmin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

async function main() {
  // 1. The dishes themselves.
  let added = 0;
  let updated = 0;
  for (const { photo, ...food } of IDEA_FOODS) {
    const [existing] = await db.select({ id: foods.id }).from(foods).where(systemFood(food.name)).limit(1);
    if (existing) {
      // An idea whose photo was taken off the list loses the one stored for it.
      await db.update(foods).set(photo ? food : { ...food, imageUrl: null, imageCredit: null }).where(eq(foods.id, existing.id));
      updated += 1;
    } else {
      await db.insert(foods).values({ ...food, source: 'system', isVerified: false });
      added += 1;
    }
  }
  let tagged = 0;
  for (const { photo, name, ...tags } of IDEA_TAGS) {
    const rows = await db
      .update(foods)
      .set(photo ? tags : { ...tags, imageUrl: null, imageCredit: null })
      .where(systemFood(name))
      .returning({ id: foods.id });
    tagged += rows.length;
  }
  console.log(`Meal ideas: ${added} added, ${updated} updated, ${tagged} starter foods tagged.`);

  // 2. Photos, for the ones that do not have one yet.
  const { error: bucketError } = await supabaseAdmin.storage.createBucket(BUCKET, { public: true });
  if (bucketError && !/exist/i.test(bucketError.message)) throw bucketError;

  const wanted = [...IDEA_FOODS, ...IDEA_TAGS].filter(f => f.photo);
  const photos = await findPhotos([...new Set(wanted.map(f => f.photo))]);
  const stored = new Map<string, string | null>();
  let withPhoto = 0;
  for (const food of wanted) {
    const [row] = await db.select({ id: foods.id, imageUrl: foods.imageUrl }).from(foods).where(systemFood(food.name)).limit(1);
    if (!row) continue;
    if (row.imageUrl) {
      withPhoto += 1;
      continue;
    }
    const photo = photos.get(food.photo);
    if (!photo) continue;
    if (!stored.has(food.photo)) stored.set(food.photo, await storePhoto(food.photo, photo.url));
    const imageUrl = stored.get(food.photo);
    if (!imageUrl) continue;
    await db.update(foods).set({ imageUrl, imageCredit: photo.credit }).where(eq(foods.id, row.id));
    withPhoto += 1;
  }
  console.log(`Photos: ${withPhoto} of ${IDEA_FOODS.length + IDEA_TAGS.length} ideas have one (${photos.size} found on Wikipedia).`);

  // 3. What the app will actually offer: ideas rated 4 stars or more.
  const ideas = await db.select().from(foods).where(and(isNull(foods.ownerUserId), isNull(foods.barcode)));
  const shown: Record<string, number> = {};
  for (const food of ideas) {
    if (!food.mealTypes?.length || (healthRating(food)?.stars ?? 0) < 4) continue;
    for (const meal of food.mealTypes) shown[meal] = (shown[meal] ?? 0) + 1;
  }
  console.log('Offered (4 stars or more):', JSON.stringify(shown));
}

main()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
