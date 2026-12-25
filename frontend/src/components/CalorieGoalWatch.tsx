import { useEffect, useRef } from 'react';
import { useDay } from '@/hooks/queries';
import { celebrate } from '@/lib/celebrate';
import { today } from '@/lib/dates';

/** A meal that lands well past the goal is not a goal reached, so it is not celebrated. */
const OVER_ALLOWED = 1.1;

/**
 * Celebrates when today's calories reach the day's budget (the goal plus what was burned).
 * It watches the day rather than each way of logging a meal, so it holds wherever the meal
 * was logged from. Shows nothing itself; mounted once, in the root layout.
 */
export function CalorieGoalWatch() {
  const date = today();
  const day = useDay(date);
  const eaten = day.data?.totals.caloriesKcal;
  const goal = day.data?.targets?.caloriesKcal ?? null;
  const burned = day.data?.exercise?.burnedKcal ?? 0;
  /** Whether the budget had been reached the last time the day was looked at. */
  const last = useRef<{ date: string; reached: boolean } | null>(null);

  useEffect(() => {
    if (eaten === undefined || goal === null) return;
    const budget = goal + burned;
    const reached = eaten >= budget;
    const before = last.current;
    last.current = { date, reached };
    // Only the step from below the budget to it: not a day that opens already there.
    if (before && before.date === date && !before.reached && reached && eaten <= budget * OVER_ALLOWED) celebrate('calories');
  }, [date, eaten, goal, burned]);

  return null;
}
