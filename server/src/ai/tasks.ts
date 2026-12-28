// What we ask the AI and the shape we expect back. Provider-neutral: every provider
// gets the same prompt and is held to the same schema. The wording itself is in ai/prompts.ts.

import { z } from 'zod';
import { DIET_TIE_BREAK, FOOD_ESTIMATE, MEAL_ANALYST, MEAL_COACH, MEAL_PHOTO_TASK, MEAL_TEXT_TASK, SPOKEN_COACH } from './prompts';
import { withKnownNumbers } from './knownFoods';
import { AiImage, AiJsonRequest } from './types';
import {
  ALLERGEN_WORDS,
  ALLERGENS,
  type Allergen,
  CONCERNS,
  type Condition,
  CONDITION_WORDS,
  type HealthConditions,
  type Level,
  onlyKnown,
} from '../lib/health';

// Plain required fields only (no optional, no min/max): the strictest vendor JSON modes
// accept this. Ranges are enforced afterwards by cleanItems().
const aiItem = z.object({
  name: z.string(),
  quantity: z.number(),
  unit: z.string(),
  grams: z.number(),
  caloriesKcal: z.number(),
  proteinG: z.number(),
  carbsG: z.number(),
  fatG: z.number(),
  sugarG: z.number(),
  fiberG: z.number(),
  sodiumMg: z.number(),
  confidence: z.number(),
  /** vegan, veg, egg or nonveg; see DIET_TYPE_FIELDS in ai/prompts. */
  dietType: z.string(),
  /** 0 to 1: how sure the AI is of dietType, apart from the portion. */
  dietConfidence: z.number(),
  /** Allergens it likely contains, from lib/health ALLERGENS; see ALLERGEN_FIELDS in ai/prompts. */
  allergens: z.array(z.string()),
  /** What it carries that matters for a health level, from lib/health CONCERNS. */
  concerns: z.array(z.string()),
});

export const mealAnalysisSchema = z.object({
  items: z.array(aiItem),
  notes: z.string(),
});

export const photoAnalysisSchema = z.object({
  kind: z.string(),
  items: z.array(aiItem),
  notes: z.string(),
});

export const foodEstimateSchema = z.object({
  isFood: z.boolean(),
  name: z.string(),
  servingQty: z.number(),
  servingUnit: z.string(),
  servingGrams: z.number(),
  caloriesKcal: z.number(),
  proteinG: z.number(),
  carbsG: z.number(),
  fatG: z.number(),
  saturatedFatG: z.number(),
  sugarG: z.number(),
  fiberG: z.number(),
  sodiumMg: z.number(),
  isBeverage: z.boolean(),
  fruitVegPct: z.number(),
});

export const mealRecommendationsSchema = z.object({
  suggestions: z.array(
    z.object({
      title: z.string(),
      mealType: z.string(),
      reason: z.string(),
      items: z.array(aiItem),
    }),
  ),
});

export type AiItem = z.infer<typeof aiItem>;

const MAX_MENU_DISHES = 30;

export interface UserContext {
  dietPreference?: string | null;
  mealType?: string | null;
}

function contextLines(ctx: UserContext): string {
  const lines = [];
  if (ctx.mealType) lines.push(`Meal: ${ctx.mealType}.`);
  if (ctx.dietPreference && ctx.dietPreference !== 'no_preference') lines.push(`The user's diet: ${ctx.dietPreference}.`);
  return lines.join(' ');
}

/** What helps tell one food from another when logging a meal: the user's diet and cuisines. */
export interface IdentifyContext extends UserContext {
  /** Cuisines the user said they prefer, in plain words. */
  cuisines?: string[];
  /** Allergies and health levels: looked for with extra care, so the app can warn. */
  allergies?: Allergen[];
  healthConditions?: HealthConditions;
}

const DIET_HINTS: Record<string, string> = {
  vegetarian: 'vegetarian (no meat, fish or eggs)',
  vegan: 'vegan (no meat, fish, eggs, dairy or honey)',
  eggetarian: 'eggetarian (vegetarian, and eats eggs)',
  non_vegetarian: 'non-vegetarian (eats meat, fish and eggs)',
};

/**
 * The user's diet and cuisines as clues for telling look-alike foods apart (paneer or chicken
 * tikka, egg or tofu bhurji, a dosa or a crêpe). Only clues: what the user logs is what they
 * actually ate, so food that clearly is meat is still called meat.
 */
function identifyLines(ctx: IdentifyContext): string {
  const lines = [contextLines({ mealType: ctx.mealType })];
  const diet = ctx.dietPreference ? DIET_HINTS[ctx.dietPreference] : undefined;
  if (diet) lines.push(`The user's diet: ${diet}. ${DIET_TIE_BREAK}`);
  if (ctx.cuisines?.length) {
    lines.push(`Cuisines the user usually eats: ${ctx.cuisines.join(', ')}. Prefer dishes and preparations from these when unsure.`);
  }
  // Not to change what the food is: only to look harder for what matters to this user, so nothing is missed.
  if (ctx.allergies?.length) {
    lines.push(
      `The user is allergic to: ${ctx.allergies.map(a => ALLERGEN_WORDS[a]).join(', ')}. ` +
        'Check every item with extra care for these, including where they hide (nut pastes in gravies, ghee or butter, a wheat coating, til garnish) and list them in allergens.',
    );
  }
  const levels = Object.entries(ctx.healthConditions ?? {}).filter(([, level]) => level && level !== 'normal') as [Condition, Level][];
  if (levels.length) {
    lines.push(`The user's health: ${levels.map(([cond, level]) => `${level} ${CONDITION_WORDS[cond]}`).join(', ')}. Set concerns with care for these.`);
  }
  return lines.filter(Boolean).join('\n');
}

export function mealTextRequest(text: string, ctx: IdentifyContext): AiJsonRequest<z.infer<typeof mealAnalysisSchema>> {
  return {
    system: MEAL_ANALYST,
    prompt: `${identifyLines(ctx)}\n${MEAL_TEXT_TASK}\n\nDescription:\n${text}`.trim(),
    schema: mealAnalysisSchema,
    schemaName: 'meal_analysis',
  };
}

export function mealImageRequest(
  image: AiImage,
  ctx: IdentifyContext & { hint?: string | null },
): AiJsonRequest<z.infer<typeof photoAnalysisSchema>> {
  const hint = ctx.hint ? `\nThe user added this note: ${ctx.hint}` : '';
  return {
    system: MEAL_ANALYST,
    prompt: `${identifyLines(ctx)}\n${MEAL_PHOTO_TASK.replace('{maxDishes}', String(MAX_MENU_DISHES))}${hint}`.trim(),
    image,
    schema: photoAnalysisSchema,
    schemaName: 'photo_analysis',
  };
}

export type PhotoKind = 'meal' | 'menu';

/** Anything the model says other than "menu" is treated as a photo of food. */
export const photoKind = (kind: string): PhotoKind => (kind.trim().toLowerCase() === 'menu' ? 'menu' : 'meal');

/** A food or dish the user typed that is not in the catalogue yet: one typical serving of it. */
export function foodEstimateRequest(name: string): AiJsonRequest<z.infer<typeof foodEstimateSchema>> {
  return {
    system: FOOD_ESTIMATE,
    prompt: `Food: ${name}`,
    schema: foodEstimateSchema,
    schemaName: 'food_estimate',
  };
}

export const spokenCoachSchema = z.object({ reply: z.string() });

/**
 * Whether a reply says the meal's calories, and no other large number than those it was given.
 * With numbers in words the coach once said 276 aloud for a meal of 376; digits can be checked.
 */
export function saysRightNumbers(reply: string, calories: number, others: number[] = []): boolean {
  // Any script's digits, as 0-9: the ten of each script follow each other in Unicode.
  const plain = reply.replace(/\p{Nd}/gu, d => (/\d/.test(d) ? d : String((d.codePointAt(0)! - 6) % 16)));
  const said = (plain.match(/\d[\d,]*/g) ?? []).map(n => Number(n.replace(/,/g, '')));
  return said.includes(calories) && said.every(n => n < 100 || n === calories || others.includes(n));
}

/** What the coach says aloud after a meal logged by voice. */
export function spokenCoachRequest(ctx: {
  language: string;
  foods: string[];
  dietPreference?: string | null;
  meal: { caloriesKcal: number; proteinG: number };
  leftAfter: { caloriesKcal: number; proteinG: number | null } | null;
}): AiJsonRequest<z.infer<typeof spokenCoachSchema>> {
  const left = ctx.leftAfter;
  const lines = [`They ate: ${ctx.foods.join(', ')}.`, `This meal: ${ctx.meal.caloriesKcal} calories, ${ctx.meal.proteinG} grams of protein.`];
  const diet = ctx.dietPreference ? DIET_HINTS[ctx.dietPreference] : undefined;
  // Said here as well as in the system prompt: with that alone it still offered an egg dosa.
  lines.push(diet ? `Their diet: ${diet}.` : 'Their diet is not known, so the food you suggest must be vegetarian: no egg, meat or fish.');
  if (!left) lines.push('They have no daily goal yet.');
  else if (left.caloriesKcal < 0) lines.push(`After it they are ${-left.caloriesKcal} calories over their goal for the day.`);
  else lines.push(`After it they have ${left.caloriesKcal} calories left for the day.`);
  if (left?.proteinG != null) lines.push(left.proteinG > 0 ? `They still need ${left.proteinG} grams of protein.` : 'They have reached their protein goal.');
  // A reply with a wrong number is asked for again, like any answer of the wrong shape.
  const others = [ctx.meal.proteinG, Math.abs(left?.caloriesKcal ?? 0), Math.abs(left?.proteinG ?? 0)];
  const checked = spokenCoachSchema.refine(answer => saysRightNumbers(answer.reply, ctx.meal.caloriesKcal, others));
  return { system: SPOKEN_COACH.replaceAll('{language}', ctx.language), prompt: lines.join('\n'), schema: checked, schemaName: 'spoken_coach' };
}

export interface RecommendationContext extends UserContext {
  /** Cuisines the user said they prefer, in plain words. */
  cuisines: string[];
  remaining: { caloriesKcal: number; proteinG: number; carbsG: number; fatG: number } | null;
  eatenToday: string[];
  usualFoods: string[];
  count: number;
}

export function mealRecommendationsRequest(
  ctx: RecommendationContext,
): AiJsonRequest<z.infer<typeof mealRecommendationsSchema>> {
  const remaining = ctx.remaining
    ? `Still available today: ${Math.round(ctx.remaining.caloriesKcal)} kcal, ${Math.round(ctx.remaining.proteinG)} g protein, ${Math.round(ctx.remaining.carbsG)} g carbs, ${Math.round(ctx.remaining.fatG)} g fat. A negative number means the user is already over.`
    : 'The user has no daily targets yet: suggest balanced meals of moderate size.';

  return {
    system: MEAL_COACH,
    prompt: [
      contextLines(ctx),
      remaining,
      ctx.eatenToday.length ? `Already eaten today: ${ctx.eatenToday.join(', ')}.` : 'Nothing logged yet today.',
      ctx.usualFoods.length ? `Foods this user often eats: ${ctx.usualFoods.join(', ')}.` : '',
      ctx.cuisines.length ? `Cuisines this user prefers: ${ctx.cuisines.join(', ')}. Lean towards these.` : '',
      `Suggest ${ctx.count} different meals${ctx.mealType ? ` for ${ctx.mealType}` : ''}.`,
    ]
      .filter(Boolean)
      .join('\n'),
    schema: mealRecommendationsSchema,
    schemaName: 'meal_recommendations',
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const atLeastZero = (n: number) => (Number.isFinite(n) && n > 0 ? round1(n) : 0);

/** Brings AI numbers into the ranges the rest of the app accepts, and drops unusable items. */
export function cleanItems(items: AiItem[]) {
  return items
    .filter(i => i.name.trim() !== '' && Number.isFinite(i.quantity) && i.quantity > 0)
    .map(i => ({
      name: i.name.trim().slice(0, 200),
      quantity: round1(i.quantity),
      unit: i.unit.trim().slice(0, 50) || 'serving',
      grams: i.grams > 0 ? round1(i.grams) : null,
      caloriesKcal: atLeastZero(i.caloriesKcal),
      proteinG: atLeastZero(i.proteinG),
      carbsG: atLeastZero(i.carbsG),
      fatG: atLeastZero(i.fatG),
      sugarG: atLeastZero(i.sugarG),
      fiberG: atLeastZero(i.fiberG),
      sodiumMg: atLeastZero(i.sodiumMg),
      confidence: unit(i.confidence),
      dietType: dietTypeOf(i.dietType),
      dietConfidence: unit(i.dietConfidence),
      allergens: onlyKnown(ALLERGENS, i.allergens),
      concerns: onlyKnown(CONCERNS, i.concerns),
    }));
}

/** Calories the user gave themselves ("a bar, 210 kcal", "200 कैलोरी"): those are kept. */
const GIVES_CALORIES = /k?cal\b|calorie|कैलोरी|ক্যালোরি|કેલરી|ಕ್ಯಾಲೊರಿ|കലോറി|କ୍ୟାଲୋରୀ|ਕੈਲੋਰੀ|கலோரி|కేలరీ/i;

/** "Without sugar", in the languages the app is spoken to in. */
const NO_SUGAR =
  /without sugar|no sugar|sugar[- ]?(?:free|less)|unsweetened|(?:बिना|बगैर) (?:चीनी|शक्कर)|(?:चीनी|शक्कर) के बिना|साखर नसले|बिनसाखर|চিনি ছাড়া|ખાંડ વગર|ਬਿਨਾਂ ਖੰਡ|ਖੰਡ ਤੋਂ ਬਿਨਾਂ|சர்க்கரை இல்லா|చక్కెర లేకుండా|చక్కెర లేని|ಸಕ್ಕರೆ ಇಲ್ಲದ|പഞ്ചസാര ഇല്ലാ|ଚିନି ବିନା/i;
const TEA = /^(?:masala |milk )?(?:chai|tea)$/i;

/**
 * The AI sometimes answers just "chai" for "chai without sugar", which has twice the calories.
 * Only when tea is the one thing in the meal: otherwise the words may be about something else.
 */
const unsweetened = (items: AiItem[], text: string) =>
  items.length === 1 && TEA.test(items[0].name.trim()) && NO_SUGAR.test(text) ? [{ ...items[0], name: 'chai without sugar' }] : items;

/**
 * The foods of a meal, with the same numbers each time for the everyday ones (ai/knownFoods).
 * Numbers that were given are left alone: by the user in their words, or printed on a pack or menu.
 */
export function mealItems(items: AiItem[], from: { text?: string | null; printed?: boolean }) {
  const clean = cleanItems(unsweetened(items, from.text ?? ''));
  return from.printed || GIVES_CALORIES.test(from.text ?? '') ? clean : clean.map(withKnownNumbers);
}

const unit = (n: number) => Math.min(Math.max(Number.isFinite(n) ? n : 0, 0), 1);

export const DIET_TYPES = ['vegan', 'veg', 'egg', 'nonveg'] as const;
export type DietType = (typeof DIET_TYPES)[number];

/** The AI's word for what kind of food an item is, or null when it gave none the app knows. */
function dietTypeOf(value: unknown): DietType | null {
  const word = typeof value === 'string' ? value.trim().toLowerCase().replace(/[^a-z]/g, '') : '';
  return (DIET_TYPES as readonly string[]).includes(word) ? (word as DietType) : null;
}
