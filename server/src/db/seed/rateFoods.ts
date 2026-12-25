// Works out the health rating of every food and stores it (foods.rating_score), so the
// database can rank and filter by it. The app keeps the score up to date as foods are saved;
// run this after loading foods some other way, or after changing lib/rating.ts.
// Safe to run repeatedly. Usage: npm run db:rate

import { asc, gt } from 'drizzle-orm';
import { ratingScoreOf } from '../../lib/rating';
import { db, sqlClient } from '../client';
import { foods } from '../schema';

const READ_AT_ONCE = 5000;
const WRITE_AT_ONCE = 1000;

async function main() {
  let after = '00000000-0000-0000-0000-000000000000';
  let seen = 0;
  let changed = 0;
  for (;;) {
    const rows = await db
      .select({
        id: foods.id,
        ratingScore: foods.ratingScore,
        servingGrams: foods.servingGrams,
        name: foods.name,
        carbsG: foods.carbsG,
        caloriesKcal: foods.caloriesKcal,
        proteinG: foods.proteinG,
        fatG: foods.fatG,
        saturatedFatG: foods.saturatedFatG,
        sugarG: foods.sugarG,
        fiberG: foods.fiberG,
        sodiumMg: foods.sodiumMg,
        isBeverage: foods.isBeverage,
        fruitVegPct: foods.fruitVegPct,
        nutriGrade: foods.nutriGrade,
        nutriKind: foods.nutriKind,
        additives: foods.additives,
        ingredients: foods.ingredients,
      })
      .from(foods)
      .where(gt(foods.id, after))
      .orderBy(asc(foods.id))
      .limit(READ_AT_ONCE);
    if (rows.length === 0) break;
    after = rows[rows.length - 1].id;
    seen += rows.length;

    const stale = rows.map(row => ({ id: row.id, score: ratingScoreOf(row), was: row.ratingScore })).filter(r => r.score !== r.was);
    for (let i = 0; i < stale.length; i += WRITE_AT_ONCE) {
      const batch = stale.slice(i, i + WRITE_AT_ONCE);
      // One statement for the whole batch: the new scores go in as a list of { id, score }.
      await sqlClient`
        update foods set rating_score = v.score
        from jsonb_to_recordset(${JSON.stringify(batch.map(r => ({ id: r.id, score: r.score })))}::jsonb) as v(id uuid, score numeric)
        where foods.id = v.id`;
    }
    changed += stale.length;
    console.log(`${seen} foods checked, ${changed} scores stored so far.`);
  }
  console.log(`Ratings: ${seen} foods checked, ${changed} scores stored or changed.`);
}

main()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
