// Adds system foods that are not in the database yet, and brings the rating values of the
// ones already there up to date. Safe to run repeatedly.
// Usage: npm run db:seed

import { and, eq, isNull } from 'drizzle-orm';
import { db, sqlClient } from '../client';
import { foods } from '../schema';
import { SYSTEM_FOODS } from './systemFoods';

async function main() {
  const existing = await db.select({ name: foods.name }).from(foods).where(isNull(foods.ownerUserId));
  const have = new Set(existing.map(f => f.name.toLowerCase()));
  const missing = SYSTEM_FOODS.filter(f => !have.has(f.name.toLowerCase()));

  if (missing.length > 0) {
    await db.insert(foods).values(missing.map(f => ({ ...f, source: 'system' as const, isVerified: false })));
  }
  // Foods seeded before the health rating existed lack the values it needs.
  for (const food of SYSTEM_FOODS.filter(f => have.has(f.name.toLowerCase()))) {
    await db
      .update(foods)
      .set({ saturatedFatG: food.saturatedFatG, isBeverage: food.isBeverage, fruitVegPct: food.fruitVegPct })
      .where(and(isNull(foods.ownerUserId), isNull(foods.barcode), eq(foods.name, food.name)));
  }
  console.log(`System foods: ${missing.length} added, ${have.size} already present and refreshed.`);
}

main()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
