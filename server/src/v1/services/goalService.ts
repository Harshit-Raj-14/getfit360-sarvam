import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db, Executor } from '../../db/client';
import { nutritionGoals, profiles, weightLogs } from '../../db/schema';
import { addDays, ageOn, todayIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { bulkWeeklyGainKg, calculateTargets, GoalType, NUTRITION, Targets } from '../../lib/nutrition';
import { latestWeightKg } from './weightService';

export interface GoalInput {
  goalType: GoalType;
  targetWeightKg?: number | null;
  weeklyPaceKg?: number | null;
  // Any of these overrides the calculated value.
  caloriesKcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  sugarG?: number;
  fiberG?: number;
  sodiumMg?: number;
}

const goalColumns = {
  id: nutritionGoals.id,
  goalType: nutritionGoals.goalType,
  targetWeightKg: nutritionGoals.targetWeightKg,
  weeklyPaceKg: nutritionGoals.weeklyPaceKg,
  caloriesKcal: nutritionGoals.caloriesKcal,
  proteinG: nutritionGoals.proteinG,
  carbsG: nutritionGoals.carbsG,
  fatG: nutritionGoals.fatG,
  sugarG: nutritionGoals.sugarG,
  fiberG: nutritionGoals.fiberG,
  sodiumMg: nutritionGoals.sodiumMg,
  isCustom: nutritionGoals.isCustom,
  effectiveFrom: nutritionGoals.effectiveFrom,
  effectiveTo: nutritionGoals.effectiveTo,
  createdAt: nutritionGoals.createdAt,
};

const OVERRIDABLE = ['caloriesKcal', 'proteinG', 'carbsG', 'fatG', 'sugarG', 'fiberG', 'sodiumMg'] as const;

/** Suggested targets from the user's profile and latest weight; nothing is saved. */
export async function suggestTargets(userId: string, input: GoalInput, ex: Executor = db) {
  const [profile] = await ex
    .select({
      sex: profiles.sex,
      dateOfBirth: profiles.dateOfBirth,
      heightCm: profiles.heightCm,
      activityLevel: profiles.activityLevel,
      timezone: profiles.timezone,
      // The latest weight, read with the profile.
      weightKg: sql<number | null>`(
        select w.weight_kg from weight_logs w
        where w.user_id = ${userId}
        order by w.logged_on desc
        limit 1
      )`.mapWith(weightLogs.weightKg),
    })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  // Without a profile row there is nothing to work from; the weight is still looked for, as it was.
  const weightKg = profile ? profile.weightKg : await latestWeightKg(userId, ex);

  if (!profile?.sex || !profile.dateOfBirth || !profile.heightCm || !profile.activityLevel || weightKg === null) {
    throw new AppError(
      409,
      'PROFILE_INCOMPLETE',
      'Date of birth, sex, height, activity level and weight are needed to calculate targets',
    );
  }

  const today = todayIn(profile.timezone);
  const ageYears = ageOn(profile.dateOfBirth, today);
  if (input.goalType === 'bulk' && ageYears < NUTRITION.bulkMinAge) {
    throw new AppError(400, 'VALIDATION_ERROR', `Bulking up is for ages ${NUTRITION.bulkMinAge} and over. Choose to gain weight instead`);
  }
  const calculated = calculateTargets({
    sex: profile.sex,
    ageYears,
    heightCm: profile.heightCm,
    weightKg,
    activityLevel: profile.activityLevel,
    goalType: input.goalType,
    weeklyPaceKg: input.goalType === 'maintain' ? 0 : (input.weeklyPaceKg ?? 0),
  });

  return { today, calculated };
}

export async function getCurrentGoal(userId: string, ex: Executor = db) {
  const [goal] = await ex
    .select(goalColumns)
    .from(nutritionGoals)
    .where(and(eq(nutritionGoals.userId, userId), isNull(nutritionGoals.effectiveTo)))
    .limit(1);
  return goal ?? null;
}

export async function listGoals(userId: string) {
  return db
    .select(goalColumns)
    .from(nutritionGoals)
    .where(eq(nutritionGoals.userId, userId))
    .orderBy(desc(nutritionGoals.effectiveFrom));
}

/**
 * Sets the user's goal from today. History is kept: the previous goal is closed
 * as of yesterday, so past days are still judged against the goal active then.
 * Setting a goal twice on the same day replaces that day's goal.
 */
async function setGoalWith(ex: Executor, userId: string, input: GoalInput) {
  const { today, calculated } = await suggestTargets(userId, input, ex);

  const targets: Targets = { ...calculated };
  let isCustom = false;
  for (const key of OVERRIDABLE) {
    const value = input[key];
    if (value !== undefined) {
      targets[key] = value;
      isCustom = true;
    }
  }

  const values = {
    goalType: input.goalType,
    targetWeightKg: input.targetWeightKg ?? null,
    // A bulk has no pace to choose: what it is expected to add in a week follows from its surplus.
    weeklyPaceKg: input.goalType === 'maintain' ? 0 : input.goalType === 'bulk' ? bulkWeeklyGainKg(calculated.tdee) : (input.weeklyPaceKg ?? null),
    caloriesKcal: Math.round(targets.caloriesKcal),
    proteinG: targets.proteinG,
    carbsG: targets.carbsG,
    fatG: targets.fatG,
    sugarG: targets.sugarG,
    fiberG: targets.fiberG,
    sodiumMg: targets.sodiumMg,
    isCustom,
  };

  const current = await getCurrentGoal(userId, ex);

  if (current && current.effectiveFrom >= today) {
    const [goal] = await ex
      .update(nutritionGoals)
      .set(values)
      .where(and(eq(nutritionGoals.id, current.id), eq(nutritionGoals.userId, userId)))
      .returning(goalColumns);
    return goal;
  }

  if (current) {
    await ex
      .update(nutritionGoals)
      .set({ effectiveTo: addDays(today, -1) })
      .where(and(eq(nutritionGoals.id, current.id), eq(nutritionGoals.userId, userId)));
  }

  const [goal] = await ex
    .insert(nutritionGoals)
    .values({ userId, ...values, effectiveFrom: today })
    .returning(goalColumns);
  return goal;
}

/** Pass a transaction to make the goal change part of a larger write (onboarding). */
export async function setGoal(userId: string, input: GoalInput, ex?: Executor) {
  if (ex) return setGoalWith(ex, userId, input);
  return db.transaction(tx => setGoalWith(tx, userId, input));
}
