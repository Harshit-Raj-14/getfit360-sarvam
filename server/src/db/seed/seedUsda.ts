// Adds everyday, unbranded foods (fruit, vegetables, grains, pulses, nuts, dairy, eggs, meat,
// fish, oils, spices, basic drinks) as system foods. The data is a cleaned selection from USDA
// FoodData Central, SR Legacy release (public domain, CC0): data/usdaFoods.json, nutrients per
// one serving. A food whose name is already among the system foods is skipped, so this is safe
// to run repeatedly.
// Usage: npm run db:seed:usda

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, isNull } from 'drizzle-orm';
import { db, sqlClient } from '../client';
import { foods } from '../schema';

interface UsdaFood {
  name: string;
  servingQty: number;
  servingUnit: string;
  servingGrams: number;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG: number | null;
  fiberG: number | null;
  sodiumMg: number | null;
  saturatedFatG: number | null;
  isBeverage: boolean;
  fruitVegPct: number;
  /** FoodData Central id, kept in the file for reference only. */
  fdcId: number;
}

const BATCH = 500;

async function main() {
  const all: UsdaFood[] = JSON.parse(readFileSync(join(__dirname, 'data', 'usdaFoods.json'), 'utf8'));

  // Only everyday foods count as "already there": a packaged product may share a name (a brand's "Olive oil").
  const existing = await db.select({ name: foods.name }).from(foods).where(and(isNull(foods.ownerUserId), isNull(foods.barcode)));
  const have = new Set(existing.map(f => f.name.trim().toLowerCase()));

  const missing: UsdaFood[] = [];
  for (const food of all) {
    const key = food.name.trim().toLowerCase();
    if (have.has(key)) continue;
    have.add(key); // also guards against a repeated name inside the file
    missing.push(food);
  }

  for (let i = 0; i < missing.length; i += BATCH) {
    await db.insert(foods).values(
      missing.slice(i, i + BATCH).map(({ fdcId: _fdcId, ...f }) => ({
        ...f,
        source: 'system' as const,
        ownerUserId: null,
        brand: null,
        barcode: null,
        category: null,
        nutriGrade: null, // the app works the rating out itself
        isVerified: false,
      })),
    );
  }
  console.log(`USDA foods: ${missing.length} added, ${all.length - missing.length} skipped (name already present), ${all.length} in file.`);
}

main()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
