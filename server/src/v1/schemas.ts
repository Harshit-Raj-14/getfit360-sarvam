// Request schemas shared by more than one feature router.

import { z } from 'zod';
import { ageOn, isValidTimezone } from '../lib/dates';
import { ALLERGENS, LEVELS } from '../lib/health';
import { NUTRITION } from '../lib/nutrition';
import { usernameProblem } from '../lib/username';

export const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(v => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Not a real date');

export const id = z.uuid('Invalid id');
export const idParams = z.object({ id });

export const weightKg = z.number().min(20).max(400);

export const mealType = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);
export const inputMethod = z.enum(['typed', 'voice', 'camera', 'meal_plan', 'manual']);

const MIN_AGE = 18;
const MAX_AGE = 110;

export const profileFields = {
  fullName: z.string().trim().min(1).max(100),
  dateOfBirth: day.refine(v => {
    const age = ageOn(v, new Date().toISOString().slice(0, 10));
    return age >= MIN_AGE && age <= MAX_AGE;
  }, `Age must be between ${MIN_AGE} and ${MAX_AGE}`),
  sex: z.enum(['male', 'female', 'other']),
  heightCm: z.number().min(50).max(272),
  activityLevel: z.enum(['sedentary', 'light', 'moderate', 'active', 'very_active']),
  dietPreference: z.enum(['no_preference', 'vegetarian', 'vegan', 'eggetarian', 'non_vegetarian']),
  unitSystem: z.enum(['metric', 'imperial']),
  timezone: z.string().refine(isValidTimezone, 'Unknown timezone'),
};

/** A username as the user typed it, checked against the rule in lib/username.ts. */
export const username = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    const problem = usernameProblem(value);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  });

export const goalSchema = z.object({
  goalType: z.enum(['lose', 'maintain', 'gain', 'bulk']),
  targetWeightKg: weightKg.nullish(),
  weeklyPaceKg: z.number().min(0).max(NUTRITION.maxWeeklyPaceKg).nullish(),
  caloriesKcal: z.number().min(800).max(10000).optional(),
  proteinG: z.number().min(0).max(1000).optional(),
  carbsG: z.number().min(0).max(2000).optional(),
  fatG: z.number().min(0).max(1000).optional(),
  sugarG: z.number().min(0).max(1000).optional(),
  fiberG: z.number().min(0).max(500).optional(),
  sodiumMg: z.number().min(0).max(20000).optional(),
});

/** Nutrient values as they appear on foods, plan items and logged items. */
export const nutrientFields = {
  caloriesKcal: z.number().min(0).max(20000),
  proteinG: z.number().min(0).max(2000).default(0),
  carbsG: z.number().min(0).max(5000).default(0),
  fatG: z.number().min(0).max(2000).default(0),
  sugarG: z.number().min(0).max(5000).nullish(),
  fiberG: z.number().min(0).max(1000).nullish(),
  sodiumMg: z.number().min(0).max(100000).nullish(),
};

const level = z.enum(LEVELS);

/** Food allergies and health levels, told at onboarding and changed in the profile. */
export const healthFields = {
  allergies: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length),
  healthConditions: z.object({ bloodPressure: level, bloodSugar: level, cholesterol: level, uricAcid: level }).partial().strict(),
};
