// Adds packaged products sold in a country, India by default (from Open Food Facts), as system foods, so they can
// be searched, logged, scanned and rated. Most popular first. Safe to run repeatedly:
// products already present, by barcode or by brand and name, are skipped.
// Usage: npm run db:seed:products [-- <how many to add> [country, in English, e.g. india]]
// Several runs for different countries can go at the same time: each page is checked against
// the database just before it is saved. SEED_ORDERINGS (comma list) and SEED_PAUSE_MS
// override the orderings gone through and the pause between pages; SEED_START_PAGE resumes a
// run part-way, SEED_SKIP_REFRESH=1 leaves products already stored untouched, and SEED_QUERY
// searches by something other than a country (a brand, say).

import { eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { PRODUCT_SEARCH_PAGES, searchProducts } from '../../lib/productLookup';
import { ratingScoreOf } from '../../lib/rating';
import { db, sqlClient } from '../client';
import { foods } from '../schema';

const DEFAULT_COUNTRY = 'india';
const DEFAULT_COUNT = 300;
// The search returns at most 10,000 products per ordering, and about a quarter of them have
// no usable nutrition data. Going through several orderings reaches more of the catalogue:
// the most scanned first, then the newest and the oldest entries.
const ORDERINGS = process.env.SEED_ORDERINGS?.split(',').map(o => o.trim()).filter(Boolean) ?? ['-unique_scans_n', '-created_t', 'created_t'];
const PAUSE_BETWEEN_PAGES_MS = Number(process.env.SEED_PAUSE_MS) || 1_000;
const START_PAGE = Number(process.env.SEED_START_PAGE) || 1;
const SKIP_REFRESH = process.env.SEED_SKIP_REFRESH === '1';
// Instead of a country: any search of the product database, e.g. SEED_QUERY='brands_tags:"amul"'.
const QUERY = process.env.SEED_QUERY?.trim() || undefined;
const RETRIES = 4;
const RETRY_WAIT_MS = 15_000;
const UPDATES_AT_ONCE = 10;

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function fetchPage(country: string, ordering: string, page: number) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await searchProducts(country, ordering, page, QUERY);
    } catch (err) {
      if (attempt > RETRIES) throw err;
      console.log(`Page ${page}: ${err instanceof Error ? err.message : err}. Trying again shortly.`);
      await wait(RETRY_WAIT_MS);
    }
  }
}

const nameKey = (p: { brand: string | null; name: string }) => `${p.brand ?? ''}|${p.name}`.toLowerCase();

async function main() {
  // 0 adds nothing and only refreshes the products already stored.
  const wanted = process.argv[2] === '0' ? 0 : Number(process.argv[2]) || DEFAULT_COUNT;
  const country = (process.argv[3] ?? DEFAULT_COUNTRY).toLowerCase();
  const existing = await db
    .select({ barcode: foods.barcode, brand: foods.brand, name: foods.name })
    .from(foods)
    .where(isNotNull(foods.barcode));
  const barcodes = new Set(existing.map(f => f.barcode));
  // The same product is often listed under several barcodes (pack sizes); keep one of each.
  const names = new Set(existing.map(nameKey));

  let added = 0;
  let refreshed = 0;
  for (const ordering of ORDERINGS) {
    // A run that adds nothing new still goes through every page, to refresh what is stored.
    for (let page = START_PAGE; page <= PRODUCT_SEARCH_PAGES && (added < wanted || wanted === 0); page++) {
      await wait(PAUSE_BETWEEN_PAGES_MS);
      const products = await fetchPage(country, ordering, page);
      if (products === null) break; // past the last page of this ordering

      // Products already stored get the values the health rating needs, which older runs did not save.
      const known = SKIP_REFRESH ? [] : products.filter(p => barcodes.has(p.barcode));
      for (let i = 0; i < known.length; i += UPDATES_AT_ONCE) {
        await Promise.all(
          known.slice(i, i + UPDATES_AT_ONCE).map(p =>
            db
              .update(foods)
              .set({
                saturatedFatG: p.saturatedFatG,
                nutriGrade: p.nutriGrade,
                isBeverage: p.isBeverage,
                // The search service may leave out the Nutri-Score working: what is on record is then kept.
                // (an undefined value is left out of the update).
                nutriKind: p.nutriKind ?? undefined,
                fruitVegPct: sql`coalesce(${foods.fruitVegPct}, ${p.fruitVegPct})`,
                additives: p.additives ?? undefined,
                category: p.category,
                novaGroup: p.novaGroup,
                imageUrl: p.imageUrl,
                imageCredit: p.imageCredit,
              })
              .where(eq(foods.barcode, p.barcode)),
          ),
        );
      }
      refreshed += known.length;

      const unseen = products.filter(p => {
        if (barcodes.has(p.barcode) || names.has(nameKey(p))) return false;
        barcodes.add(p.barcode);
        names.add(nameKey(p));
        return true;
      });
      // Another run may have saved some of these since this one started.
      const taken = unseen.length
        ? new Set(
            (
              await db
                .select({ barcode: foods.barcode })
                .from(foods)
                .where(inArray(foods.barcode, unseen.map(p => p.barcode)))
            ).map(f => f.barcode),
          )
        : new Set<string | null>();
      const fresh = unseen.filter(p => !taken.has(p.barcode));
      const rows = fresh.slice(0, wanted - added).map(p => ({ ...p, ratingScore: ratingScoreOf(p), source: 'system' as const, isVerified: false }));
      let saved = 0;
      if (rows.length > 0) {
        try {
          await db.insert(foods).values(rows);
          saved = rows.length;
        } catch {
          // One bad record must not lose the page: save them one at a time and skip the bad one.
          for (const row of rows) {
            try {
              await db.insert(foods).values(row);
              saved += 1;
            } catch {
              console.log(`Skipped ${row.barcode} (${row.name}): the database rejected its values.`);
            }
          }
        }
        added += saved;
      }
      if (page % 10 === 0) console.log(`${ordering} page ${page}: ${added} added, ${refreshed} refreshed so far.`);
    }
  }
  console.log(`Packaged products: ${added} added, ${refreshed} refreshed, ${existing.length} were already present.`);
}

main()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
