import { describe, expect, it } from 'vitest';
import { addDays } from '../src/lib/dates';
import { streaksOf } from '../src/v1/services/progressService';

type Day = Parameters<typeof streaksOf>[0][number];

/** Days from `start`, one per letter: L logged and goal and water met, l logged only, n nirjala fast, . nothing. */
function daysFrom(start: string, pattern: string): Day[] {
  return [...pattern].map((ch, i) => ({
    date: addDays(start, i),
    logged: ch !== '.',
    caloriesKcal: 0,
    caloriesTarget: 2000,
    caloriesMet: ch === 'L',
    proteinG: 0,
    proteinTarget: 100,
    proteinMet: ch === 'L',
    waterMl: ch === 'L' ? 3000 : 0,
    waterMet: ch === 'L',
    burnedKcal: 0,
    goalMet: ch === 'L',
    fast: ch === 'n' ? { kind: 'nirjala' as const, hours: null } : null,
  }));
}

describe('progress streaks', () => {
  it('counts a streak that started before the range whole', () => {
    // Ten days before the range began are all met, then five in the range: a 15-day streak.
    const all = daysFrom('2026-09-20', '.' + 'L'.repeat(15));
    const s = streaksOf(all, new Set(), '2026-10-01', '2026-10-05');
    expect(s.logging).toEqual({ current: 15, best: 15 });
    expect(s.goal).toEqual({ current: 15, best: 15 });
    expect(s.cut).toBe(false);
  });

  it('asks for more days when a streak fills everything read before the range', () => {
    const all = daysFrom('2026-09-25', 'L'.repeat(11));
    expect(streaksOf(all, new Set(), '2026-10-01', '2026-10-05').cut).toBe(true);
  });

  it('does not let today break a streak, and skips a nirjala day for water and goal', () => {
    const all = daysFrom('2026-09-30', '.LLnL' + 'l');
    const today = all[all.length - 1].date;
    const s = streaksOf(all, new Set(), '2026-10-01', today);
    expect(s.logging.current).toBe(5);
    // The nirjala day neither breaks nor adds; today, not met yet, does not break either.
    expect(s.goal.current).toBe(3);
    expect(s.water.current).toBe(3);
  });

  it('a best run outside the range does not count', () => {
    const all = daysFrom('2026-09-20', '.' + 'L'.repeat(8) + '...LL');
    const s = streaksOf(all, new Set(), '2026-10-01', '2026-10-01');
    expect(s.logging.best).toBe(2);
  });
});
