import type { DayDashboard } from '@/api/types';
import type { ColorName } from '@/theme';
import { fmt } from './units';

export interface DayInsight {
  emoji: string;
  text: string;
  /** The tint behind the line: good news, something to fix, or plain information. */
  tone: 'good' | 'nudge' | 'info';
}

export const INSIGHT_TINT: Record<DayInsight['tone'], ColorName> = {
  good: 'brandSoft',
  nudge: 'gradeCSoft',
  info: 'surfaceAlt',
};

/** Over the goal by more than this share counts as over; a little either way is on target. */
const SLACK = 0.1;
/** Protein below this share of its target is worth a word. */
const PROTEIN_SHORT = 0.75;

/**
 * The one thing most worth saying about a day, in a sentence. Only one, so the diary stays
 * calm: the first of these that applies wins, roughly from most to least useful to act on.
 */
export function dayInsight(day: DayDashboard, isToday: boolean): DayInsight | null {
  const { totals, targets, meals, water } = day;
  if (meals.length === 0) {
    return isToday
      ? { emoji: '📸', tone: 'info', text: 'Nothing logged yet. A photo of your next meal is all it takes.' }
      : { emoji: '🗓️', tone: 'info', text: 'Nothing was logged this day.' };
  }
  if (!targets) return null;

  const burned = day.exercise?.burnedKcal ?? 0;
  const budget = targets.caloriesKcal + burned;
  const over = totals.caloriesKcal - budget;
  const proteinGap = targets.proteinG - totals.proteinG;
  const proteinLow = totals.proteinG < targets.proteinG * PROTEIN_SHORT;

  if (budget > 0 && over > budget * SLACK) {
    return isToday
      ? { emoji: '🚶', tone: 'nudge', text: `${fmt(over)} kcal over today. A brisk 30-minute walk burns about 150.` }
      : { emoji: '📈', tone: 'nudge', text: `This day ended ${fmt(over)} kcal over your goal.` };
  }
  if (proteinLow) {
    return isToday
      ? { emoji: '💪', tone: 'nudge', text: `Protein is ${fmt(proteinGap)} g short. Curd, paneer, eggs or dal at your next meal would close it.` }
      : { emoji: '💪', tone: 'nudge', text: `Protein fell ${fmt(proteinGap)} g short this day.` };
  }
  if (targets.sugarG && (totals.sugarG ?? 0) > targets.sugarG) {
    return { emoji: '🍬', tone: 'nudge', text: `Sugar is ${fmt((totals.sugarG ?? 0) - targets.sugarG)} g past its limit. Sweets and juices add up fast.` };
  }
  if (isToday && water && water.goalMl > 0 && water.totalMl < water.goalMl / 2 && new Date().getHours() >= 14) {
    return { emoji: '💧', tone: 'nudge', text: `Only ${fmt(water.totalMl)} ml of water so far. ${fmt(water.goalMl - water.totalMl)} ml to go.` };
  }
  if (targets.fiberG && (totals.fiberG ?? 0) < targets.fiberG / 2 && meals.length >= 2) {
    return { emoji: '🥗', tone: 'nudge', text: 'Fibre is low. Fruit, salad or whole grains would help.' };
  }
  if (over >= -budget * SLACK) {
    return { emoji: '🎯', tone: 'good', text: isToday ? 'On target, with protein on track. Nicely done.' : 'On target, with protein on track. A good day.' };
  }
  return isToday
    ? { emoji: '🍽️', tone: 'info', text: `${fmt(-over)} kcal left, with protein on track. Room for a proper meal.` }
    : { emoji: '✅', tone: 'good', text: 'Under your goal, with protein on track.' };
}
