// What counts as "meeting the goal" on a day. Tune here; nothing else hard-codes these.

export const GOAL_RULES = {
  /** Calories count as on target within this share of the target, either side. */
  calorieTolerance: 0.1,
  /** Protein counts as met at this share of the target or more. */
  proteinMinShare: 0.9,
} as const;

export function caloriesOnTarget(consumed: number, target: number): boolean {
  return Math.abs(consumed - target) <= target * GOAL_RULES.calorieTolerance;
}

export function proteinMet(consumed: number, target: number): boolean {
  return consumed >= target * GOAL_RULES.proteinMinShare;
}
