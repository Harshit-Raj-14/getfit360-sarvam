// Adds Indian home-cooked dishes (dals, sabzis, breads, rice dishes, snacks, sweets, chutneys)
// to the system foods, skipping any whose name is already there. Safe to run repeatedly.
// Usage: npm run db:seed:dishes
//
// Data: data/indianDishes.json, made from the Indian Nutrient Databank (INDB), release 2024.11,
// by Anuvaad Solutions — https://www.anuvaad.org.in/indian-nutrient-databank/ and
// https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-
// Please cite: Vijayakumar A, Dubasi HB, Awasthi A, Jaacks LM. Development of an Indian Food
// Composition Database. Current Developments in Nutrition. 2024;8(7):103790.
// https://doi.org/10.1016/j.cdnut.2024.103790 (open access, CC BY 4.0).
// The data files carry no licence file of their own; the paper calls the INDB an "open-access
// resource [that] can be used by researchers, the government, and the private and third sectors".
// Names, serving units and rounding are ours; fruitVegPct, dietType and isBeverage are our
// estimates from the INDB ingredient lists; sugarG is free sugar. Values are calculated from
// recipes, not lab-measured (is_verified = false).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, isNull } from 'drizzle-orm';
import { db, sqlClient } from '../client';
import { foods } from '../schema';

type Dish = {
  code: string; // INDB recipe code, kept in the file for traceability only
  name: string;
  servingQty: number;
  servingUnit: string;
  servingGrams: number;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG: number;
  fiberG: number;
  sodiumMg: number;
  saturatedFatG: number;
  isBeverage: boolean;
  fruitVegPct: number;
  dietType: 'vegan' | 'veg' | 'egg' | 'nonveg' | null;
};

const BATCH = 200;

async function main() {
  const file = JSON.parse(readFileSync(join(__dirname, 'data', 'indianDishes.json'), 'utf8')) as { dishes: Dish[] };

  // Only everyday foods count as "already there": a packaged product may share a name (a brand's "Olive oil").
  const existing = await db.select({ name: foods.name }).from(foods).where(and(isNull(foods.ownerUserId), isNull(foods.barcode)));
  const have = new Set(existing.map(f => f.name.trim().toLowerCase()));

  const missing: Dish[] = [];
  for (const dish of file.dishes) {
    const key = dish.name.trim().toLowerCase();
    if (have.has(key)) continue;
    have.add(key); // also guards against a repeated name inside the file
    missing.push(dish);
  }

  for (let i = 0; i < missing.length; i += BATCH) {
    await db.insert(foods).values(
      missing.slice(i, i + BATCH).map(({ code: _code, ...dish }) => ({
        ...dish,
        source: 'system' as const,
        ownerUserId: null,
        brand: null,
        barcode: null,
        category: null,
        mealTypes: null,
        nutriGrade: null,
        isVerified: false,
      })),
    );
  }
  console.log(
    `Indian dishes: ${missing.length} added, ${file.dishes.length - missing.length} skipped (name already present), ${file.dishes.length} in file.`,
  );
}

main()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
