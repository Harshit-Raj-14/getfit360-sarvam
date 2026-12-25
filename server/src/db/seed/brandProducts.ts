// Adds the packaged products the team collected itself from the brands' own label data
// (db/seed/data/brandProducts.json: name, barcode where known, and nutrition per 100 g or
// 100 ml) and marks them "front", so lists of ratings show them before the rest of the
// catalogue. A product the catalogue already has, by barcode or by brand and name, is only
// marked. Safe to run repeatedly. Usage: npm run db:seed:brands

import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { ProductCategory } from '../../lib/productLookup';
import { ratingScoreOf } from '../../lib/rating';
import { db, sqlClient } from '../client';
import { foods } from '../schema';

interface BrandProduct {
  brand: string;
  name: string;
  barcode: string | null;
  category: string;
  isBeverage: boolean;
  caloriesKcal: number;
  proteinG: number | null;
  carbsG: number | null;
  sugarG: number | null;
  fatG: number | null;
  saturatedFatG: number | null;
  fiberG: number | null;
  sodiumMg: number | null;
}

const key = (brand: string | null, name: string) => `${(brand ?? '').trim().toLowerCase()}|${name.trim().toLowerCase()}`;

async function main() {
  const all = JSON.parse(readFileSync(join(__dirname, 'data', 'brandProducts.json'), 'utf8')) as BrandProduct[];
  const barcodes = all.map(p => p.barcode).filter((b): b is string => !!b);
  const brands = [...new Set(all.map(p => p.brand.trim().toLowerCase()))];
  const known = await db
    .select({ id: foods.id, barcode: foods.barcode, brand: foods.brand, name: foods.name })
    .from(foods)
    .where(and(isNull(foods.ownerUserId), or(inArray(foods.barcode, barcodes), inArray(sql`lower(${foods.brand})`, brands))));
  const byBarcode = new Map(known.filter(k => k.barcode).map(k => [k.barcode!, k.id]));
  const byName = new Map(known.map(k => [key(k.brand, k.name), k.id]));

  const mark: string[] = [];
  const add: (typeof foods.$inferInsert)[] = [];
  const seen = new Set<string>();
  for (const p of all) {
    const existing = (p.barcode && byBarcode.get(p.barcode)) || byName.get(key(p.brand, p.name));
    if (existing) {
      mark.push(existing);
      continue;
    }
    const id = p.barcode ?? key(p.brand, p.name);
    if (seen.has(id)) continue;
    seen.add(id);
    const food = {
      name: p.name,
      brand: p.brand,
      servingQty: 100,
      servingUnit: p.isBeverage ? 'ml' : 'g',
      servingGrams: 100,
      caloriesKcal: p.caloriesKcal,
      proteinG: p.proteinG ?? 0,
      carbsG: p.carbsG ?? 0,
      fatG: p.fatG ?? 0,
      sugarG: p.sugarG,
      fiberG: p.fiberG,
      sodiumMg: p.sodiumMg,
      saturatedFatG: p.saturatedFatG,
      isBeverage: p.isBeverage,
      barcode: p.barcode,
      category: p.category as ProductCategory,
    };
    add.push({ ...food, ratingScore: ratingScoreOf(food), source: 'system', isVerified: false, isFeatured: true });
  }

  if (mark.length) await db.update(foods).set({ isFeatured: true }).where(inArray(foods.id, mark));
  if (add.length) await db.insert(foods).values(add);
  const [{ front }] = await db.select({ front: sql<number>`count(*)::int` }).from(foods).where(eq(foods.isFeatured, true));
  console.log(`Brand products: ${add.length} added, ${mark.length} already in the catalogue and marked. ${front} foods are now "front".`);
}

main()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
