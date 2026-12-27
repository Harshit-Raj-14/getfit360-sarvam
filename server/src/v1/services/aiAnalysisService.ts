import { and, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { runAi } from '../../ai/router';
import {
  cleanItems,
  foodEstimateRequest,
  mealImageRequest,
  mealItems,
  mealRecommendationsRequest,
  mealTextRequest,
  type PhotoKind,
  photoKind,
} from '../../ai/tasks';
import { AiImageType, AiJsonRequest, AiOutcome, AiTask } from '../../ai/types';
import { db } from '../../db/client';
import { aiAnalyses, mealLogItems, profiles } from '../../db/schema';
import { todayIn } from '../../lib/dates';
import { properties } from '../../lib/properties';
import { AppError } from '../../lib/errors';
import { ALLERGENS, onlyKnown } from '../../lib/health';
import { getDay } from './dashboardService';
import { addCatalogueFood, findFoodByName, getFoodByBarcode } from './foodService';

type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type AnalyzeInput =
  | { type: 'text'; text: string; inputMethod: 'typed' | 'voice'; mealType?: MealType; requestId?: string }
  | {
      type: 'image';
      imageBase64: string;
      mediaType: AiImageType;
      hint?: string;
      inputMethod: 'camera';
      mealType?: MealType;
      requestId?: string;
      /** Found in the gallery by auto-scan: counted against an allowance of its own. */
      autoScan?: boolean;
    };

const QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000;
/** "Foods this user often eats" looks this far back. */
const USUAL_FOODS_DAYS = 60;

async function userContext(userId: string) {
  const since = new Date(Date.now() - QUOTA_WINDOW_MS).toISOString();
  const [profile] = await db
    .select({
      dietPreference: profiles.dietPreference,
      timezone: profiles.timezone,
      answers: profiles.onboardingAnswers,
      allergies: profiles.allergies,
      healthConditions: profiles.healthConditions,
      // How many AI calls the user has made in the last day, read with the profile: see the quota below.
      // Auto-scan has an allowance of its own and is not counted here.
      aiCalls: sql<number>`(select count(*)::int from ai_analyses a where a.user_id = ${userId}::uuid and a.created_at >= ${since}::timestamptz and not a.auto_scan)`,
    })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  // The onboarding question stores keys like "north_indian".
  const picked = (profile?.answers as { cuisines?: unknown } | null)?.cuisines;
  const cuisines = Array.isArray(picked) ? picked.filter((c): c is string => typeof c === 'string').map(c => c.replace(/_/g, ' ')) : [];
  return {
    dietPreference: profile?.dietPreference ?? null,
    timezone: profile?.timezone ?? 'UTC',
    cuisines,
    allergies: onlyKnown(ALLERGENS, profile?.allergies),
    healthConditions: profile?.healthConditions ?? {},
    aiCalls: profile?.aiCalls,
  };
}

/**
 * Caps AI cost per user: at most AI_DAILY_QUOTA calls in any 24 hours, and apart from those
 * at most AI_AUTOSCAN_DAILY_QUOTA photos found in the gallery by auto-scan.
 * `used` is the (non-auto-scan) count when the caller has just read it; otherwise it is counted here.
 */
async function assertWithinQuota(userId: string, used?: number, autoScan = false) {
  if (used === undefined || autoScan) {
    const [row] = await db
      .select({ used: count() })
      .from(aiAnalyses)
      .where(
        and(
          eq(aiAnalyses.userId, userId),
          eq(aiAnalyses.autoScan, autoScan),
          gte(aiAnalyses.createdAt, new Date(Date.now() - QUOTA_WINDOW_MS)),
        ),
      );
    used = row.used;
  }
  const p = await properties();
  if (autoScan) {
    if (used >= p.AI_AUTOSCAN_DAILY_QUOTA) {
      throw new AppError(429, 'AUTOSCAN_QUOTA_EXCEEDED', 'Enough gallery photos checked for today. More will be checked tomorrow');
    }
    return;
  }
  if (used >= p.AI_DAILY_QUOTA) {
    throw new AppError(429, 'AI_QUOTA_EXCEEDED', 'Daily AI limit reached. Try again tomorrow');
  }
}

/**
 * The answer the AI already gave this user for the very same words, when it is recent enough
 * to be used again (AI_REUSE_TEXT_DAYS; 0 = never). People describe the same breakfast most
 * days: this spares them the wait and us the call. Null when there is none.
 */
async function sameWordsBefore<R>(userId: string, text: string) {
  const { AI_REUSE_TEXT_DAYS: days } = await properties();
  if (days <= 0) return null;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({ id: aiAnalyses.id, provider: aiAnalyses.provider, result: aiAnalyses.resultItems })
    .from(aiAnalyses)
    .where(
      and(
        eq(aiAnalyses.userId, userId),
        eq(aiAnalyses.status, 'succeeded'),
        eq(aiAnalyses.inputType, 'text_input'),
        // A described meal, not a food looked up by name or a suggestion: those are kept as 'manual'.
        inArray(aiAnalyses.inputMethod, ['typed', 'voice']),
        gte(aiAnalyses.createdAt, since),
        sql`lower(btrim(${aiAnalyses.inputText})) = ${text.trim().toLowerCase()}`,
      ),
    )
    .orderBy(desc(aiAnalyses.createdAt))
    .limit(1);
  const result = row?.result as { items?: unknown[] } | null | undefined;
  // One that found no food is asked again: the user may want another go at it.
  return row && result?.items?.length ? { analysisId: row.id, provider: row.provider ?? 'unknown', result: result as R } : null;
}

/** An analysis still marked as running after this long was cut off (a restart), and is run again. */
const STUCK_AFTER_MS = 3 * 60_000;
const ASK_AGAIN_EVERY_MS = 1500;
/** How long a repeated request waits for the first one to finish before the app is told to ask again. */
const WAIT_FOR_FIRST_MS = 50_000;

/**
 * The answer to a request the app has sent before, under the same id. A phone that goes to
 * the background loses its connection while the AI is still working; the work carries on
 * here, and when the app asks again it gets that answer instead of starting a second one.
 * Null when there is nothing to reuse and the analysis should run.
 */
async function answerToEarlierRequest<R>(userId: string, requestId: string) {
  const waitUntil = Date.now() + WAIT_FOR_FIRST_MS;
  for (;;) {
    const [row] = await db
      .select({ id: aiAnalyses.id, status: aiAnalyses.status, provider: aiAnalyses.provider, result: aiAnalyses.resultItems, createdAt: aiAnalyses.createdAt })
      .from(aiAnalyses)
      .where(and(eq(aiAnalyses.userId, userId), eq(aiAnalyses.clientRequestId, requestId)))
      .limit(1);
    if (!row) return null;
    if (row.status === 'succeeded' && row.result) return { analysisId: row.id, provider: row.provider ?? 'unknown', result: row.result as R };
    if (row.status !== 'pending' || Date.now() - row.createdAt.getTime() > STUCK_AFTER_MS) {
      // It failed or was cut off: forget it, so this request runs it afresh.
      await db.delete(aiAnalyses).where(eq(aiAnalyses.id, row.id));
      return null;
    }
    if (Date.now() > waitUntil) throw new AppError(503, 'AI_STILL_WORKING', 'Still working on it. Try again in a moment');
    await new Promise(resolve => setTimeout(resolve, ASK_AGAIN_EVERY_MS));
  }
}

/** Runs one AI call and records it (input, provider, tokens, outcome) for cost tracking and the quota. */
async function recorded<T, R>(
  userId: string,
  record: Pick<typeof aiAnalyses.$inferInsert, 'inputType' | 'inputMethod' | 'inputText' | 'imagePath' | 'autoScan'>,
  task: AiTask,
  request: AiJsonRequest<T>,
  toResult: (data: T, outcome: AiOutcome<T>) => R,
  opts: {
    /** The app's own id for this request, when it can be asked again. */
    requestId?: string;
    /** True when the caller has already looked for an earlier answer under that id. */
    earlierChecked?: boolean;
    /** The user's AI calls in the last day, when the caller has just read them. */
    used?: number;
  } = {},
): Promise<{ analysisId: string; provider: string; result: R }> {
  const { requestId } = opts;
  if (requestId && !opts.earlierChecked) {
    const earlier = await answerToEarlierRequest<R>(userId, requestId);
    if (earlier) return earlier;
  }
  await assertWithinQuota(userId, opts.used, !!record.autoScan);
  const [row] = await db
    .insert(aiAnalyses)
    .values({ userId, ...record, clientRequestId: requestId })
    .onConflictDoNothing()
    .returning({ id: aiAnalyses.id });
  if (!row) {
    // The same request arrived twice at the same moment: this one waits for the other.
    const earlier = requestId ? await answerToEarlierRequest<R>(userId, requestId) : null;
    if (earlier) return earlier;
    throw new AppError(503, 'AI_STILL_WORKING', 'Still working on it. Try again in a moment');
  }

  try {
    const outcome = await runAi(task, request);
    const result = toResult(outcome.data, outcome);
    await db
      .update(aiAnalyses)
      .set({
        status: 'succeeded',
        provider: outcome.provider,
        model: outcome.model,
        resultItems: result,
        inputTokens: outcome.usage.inputTokens,
        outputTokens: outcome.usage.outputTokens,
        latencyMs: outcome.latencyMs,
      })
      .where(eq(aiAnalyses.id, row.id));
    return { analysisId: row.id, provider: outcome.provider, result };
  } catch (err) {
    await db
      .update(aiAnalyses)
      .set({ status: 'failed', errorMessage: err instanceof Error ? err.message.slice(0, 500) : 'Unknown error' })
      .where(eq(aiAnalyses.id, row.id));
    throw err;
  }
}

/** Turns a description or a photo of a meal into draft items the user reviews before saving. */
export async function analyzeMeal(userId: string, input: AnalyzeInput) {
  type Answer = { kind: PhotoKind; items: ReturnType<typeof cleanItems>; notes: string };
  // Everything that is read before the AI is asked, together: who the user is and how much
  // they have used the AI, whether this very request was sent before, and (for words) whether
  // the same words were worked out recently.
  const [ctx, earlier, before] = await Promise.all([
    userContext(userId),
    input.requestId ? answerToEarlierRequest<Answer>(userId, input.requestId) : null,
    input.type === 'text' ? sameWordsBefore<Answer>(userId, input.text) : null,
  ]);
  const known = earlier ?? before;
  if (known) return { analysisId: known.analysisId, provider: known.provider, ...known.result };

  // Clues for telling look-alike foods apart; see identifyLines in ai/tasks.
  const shared = {
    dietPreference: ctx.dietPreference,
    cuisines: ctx.cuisines,
    allergies: ctx.allergies,
    healthConditions: ctx.healthConditions,
    mealType: input.mealType,
  };
  const asked = { requestId: input.requestId, earlierChecked: true, used: ctx.aiCalls };

  if (input.type === 'text') {
    const { analysisId, provider, result } = await recorded(
      userId,
      { inputType: 'text_input', inputMethod: input.inputMethod, inputText: input.text },
      'text',
      mealTextRequest(input.text, shared),
      data => ({ kind: 'meal' as PhotoKind, items: mealItems(data.items, { text: input.text }), notes: data.notes }),
      asked,
    );
    return { analysisId, provider, ...result };
  }

  // The photo arrives with the request, goes to the AI and is dropped: it is never stored.
  const base64 = input.imageBase64.replace(/^data:[^;]+;base64,/, '');
  if (!/^[A-Za-z0-9+/]+=*$/.test(base64)) throw new AppError(400, 'VALIDATION_ERROR', 'The photo could not be read');

  const { analysisId, provider, result } = await recorded(
    userId,
    { inputType: 'image_input', inputMethod: input.inputMethod, inputText: input.hint ?? null, autoScan: !!input.autoScan },
    'image',
    mealImageRequest({ base64, mediaType: input.mediaType }, { ...shared, hint: input.hint }),
    // For a menu the items are the dishes on it: the app lets the user pick what they had.
    (data, { printed }) => ({
      kind: photoKind(data.kind),
      items: photoKind(data.kind) === 'menu' ? cleanItems(data.items) : mealItems(data.items, { text: input.hint, printed }),
      notes: data.notes,
    }),
    asked,
  );
  return { analysisId, provider, ...result };
}

/**
 * A food the user named that is not in the catalogue: the AI describes one serving of it and
 * it is added to the shared list, so the next person who types it finds it there. The values
 * are estimates (is_verified = false), like the rest of the starter list.
 */
export async function estimateFood(userId: string, name: string) {
  const known = await findFoodByName(userId, name);
  if (known) return known;

  const { result } = await recorded(
    userId,
    { inputType: 'text_input', inputMethod: 'manual', inputText: `[food] ${name}` },
    'text',
    foodEstimateRequest(name),
    data => data,
  );
  if (!result.isFood || !result.name.trim() || !(result.caloriesKcal >= 0)) {
    throw new AppError(422, 'NOT_A_FOOD', "That doesn't look like a food. Check the spelling, or add it yourself with its nutrition values");
  }

  // The AI may tidy the name into one that is already there ("chole kulcha" for "chhole kulche").
  const sameName = await findFoodByName(userId, result.name);
  if (sameName) return sameName;

  const amount = (n: number, max: number) => (Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 10) / 10, max) : 0);
  const fat = amount(result.fatG, 2000);
  return addCatalogueFood(userId, {
    name: result.name.trim().slice(0, 200),
    servingQty: amount(result.servingQty, 1000) || 1,
    servingUnit: result.servingUnit.trim().slice(0, 50) || 'serving',
    servingGrams: amount(result.servingGrams, 5000) || null,
    caloriesKcal: amount(result.caloriesKcal, 20000),
    proteinG: amount(result.proteinG, 2000),
    carbsG: amount(result.carbsG, 5000),
    fatG: fat,
    saturatedFatG: Math.min(amount(result.saturatedFatG, 2000), fat),
    sugarG: amount(result.sugarG, 5000),
    fiberG: amount(result.fiberG, 1000),
    sodiumMg: amount(result.sodiumMg, 100000),
    isBeverage: result.isBeverage,
    fruitVegPct: Math.round(Math.min(Math.max(result.fruitVegPct, 0), 100)),
  });
}

/**
 * A scanned pack: from our catalogue, else from Open Food Facts (a product found there is added
 * to the catalogue). When neither knows it, the app offers to send the barcode to the team.
 */
export async function scanBarcode(userId: string, barcode: string) {
  return getFoodByBarcode(userId, barcode);
}

export async function getAnalysis(userId: string, analysisId: string) {
  const [row] = await db
    .select({
      id: aiAnalyses.id,
      status: aiAnalyses.status,
      inputType: aiAnalyses.inputType,
      inputMethod: aiAnalyses.inputMethod,
      inputText: aiAnalyses.inputText,
      imagePath: aiAnalyses.imagePath,
      provider: aiAnalyses.provider,
      result: aiAnalyses.resultItems,
      createdAt: aiAnalyses.createdAt,
    })
    .from(aiAnalyses)
    .where(and(eq(aiAnalyses.id, analysisId), eq(aiAnalyses.userId, userId)))
    .limit(1);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Analysis not found');
  return row;
}

/** Meals that fit what is left of today's targets, the user's diet and what they usually eat. */
export async function recommendMeals(userId: string, opts: { mealType?: MealType; count: number }) {
  const ctx = await userContext(userId);
  const [today, usual] = await Promise.all([
    getDay(userId, todayIn(ctx.timezone)),
    db
      .select({ name: mealLogItems.name, times: count() })
      .from(mealLogItems)
      .where(and(eq(mealLogItems.userId, userId), gte(mealLogItems.createdAt, new Date(Date.now() - USUAL_FOODS_DAYS * 24 * 60 * 60 * 1000))))
      .groupBy(mealLogItems.name)
      .orderBy(desc(count()))
      .limit(15),
  ]);

  const left = today.remaining;
  const request = mealRecommendationsRequest({
    dietPreference: ctx.dietPreference,
    mealType: opts.mealType,
    remaining:
      left && left.caloriesKcal !== null
        ? { caloriesKcal: left.caloriesKcal, proteinG: left.proteinG ?? 0, carbsG: left.carbsG ?? 0, fatG: left.fatG ?? 0 }
        : null,
    eatenToday: today.meals.flatMap(m => m.items.map(i => i.name)),
    usualFoods: usual.map(u => u.name),
    cuisines: ctx.cuisines,
    count: opts.count,
  });

  const { analysisId, provider, result } = await recorded(
    userId,
    { inputType: 'text_input', inputMethod: 'manual', inputText: `[recommendation] ${opts.mealType ?? 'any meal'}` },
    'text',
    request,
    data => ({
      suggestions: data.suggestions
        .map(s => ({
          title: s.title.trim().slice(0, 200),
          mealType: (['breakfast', 'lunch', 'dinner', 'snack'] as const).find(t => t === s.mealType) ?? opts.mealType ?? 'snack',
          reason: s.reason.trim().slice(0, 500),
          items: cleanItems(s.items),
        }))
        .filter(s => s.items.length > 0),
    }),
  );
  return { analysisId, provider, remaining: left, ...result };
}
