import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { MealType } from '@/api/types';
import { useDay, useSettings, useWater } from '@/hooks/queries';
import { today } from '@/lib/dates';
import { clearShownMealReminders, clearShownWaterReminders, syncReminders } from '@/lib/reminders';

/** Long enough for a few taps in a row to count as one change. */
const SETTLE_MS = 1500;
/** Set once the phone's notification question has been asked from here, so it is asked only once. */
const ASKED_KEY = 'af.reminders.asked';

/**
 * Keeps the reminders on this phone in step with the settings and with what was logged
 * today: when the app is opened, when it comes back to the front, and each time water or a
 * meal is logged. Logging water takes down a water reminder that is showing, moves the next
 * one a full interval on, and ends the day's reminders once the goal is met. Logging a meal
 * takes down its reminder and drops its second nudge.
 *
 * Reminders are on for new users, so the first time it runs with any switched on it asks for
 * the phone's permission to show them (once; after that only the Reminders page asks).
 * Shows nothing. Mounted once, for a signed-in user.
 */
export function ReminderSync() {
  const settings = useSettings().data;
  const date = today();
  const water = useWater(date).data;
  const day = useDay(date).data;

  const logs = water?.logs ?? [];
  const lastDrinkAt = logs.length ? Math.max(...logs.map(l => Date.parse(l.loggedAt))) : null;
  const goalMet = water?.goalMet ?? false;
  const drunk = water?.totalMl ?? 0;
  // Only once the day itself is here: before that nothing is known to be logged.
  const logged = day?.date === date ? [...new Set(day.meals.map(m => m.mealType))].sort() : null;
  const loggedKey = logged?.join(',') ?? '';

  const latest = useRef({ settings, lastDrinkAt, goalMet, logged });
  useEffect(() => {
    latest.current = { settings, lastDrinkAt, goalMet, logged };
  });

  // More water than a moment ago answers whatever water reminder is on the screen.
  const before = useRef<number | null>(null);
  useEffect(() => {
    if (before.current !== null && drunk > before.current) clearShownWaterReminders();
    before.current = water ? drunk : null;
  }, [drunk, water]);

  // A meal newly logged answers its reminder on the screen.
  const mealsBefore = useRef<string | null>(null);
  useEffect(() => {
    if (logged === null) return;
    const was = mealsBefore.current === null ? null : mealsBefore.current.split(',');
    if (was) logged.filter(m => !was.includes(m)).forEach(m => clearShownMealReminders(m as MealType));
    mealsBefore.current = loggedKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedKey]);

  useEffect(() => {
    if (!settings) return;
    const sync = async () => {
      const now = latest.current;
      if (!now.settings) return;
      const s = now.settings;
      const wanted = s.waterReminderEnabled || s.mealReminderEnabled || s.medicineReminderEnabled || s.dailyReportPush;
      let ask = false;
      if (wanted) {
        ask = (await AsyncStorage.getItem(ASKED_KEY).catch(() => '1')) !== '1';
        if (ask) await AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {});
      }
      await syncReminders(s, {
        ask,
        water: { lastDrinkAt: now.lastDrinkAt, goalMet: now.goalMet },
        meals: now.logged ? { logged: now.logged as MealType[] } : undefined,
      });
    };
    const run = () => {
      sync().catch(() => {});
    };
    const timer = setTimeout(run, SETTLE_MS);
    const sub = AppState.addEventListener('change', s => s === 'active' && run());
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [settings, lastDrinkAt, goalMet, loggedKey, date]);

  return null;
}
