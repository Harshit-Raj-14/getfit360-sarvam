import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useLatestWeightKg, useSetPhoneSteps } from '@/hooks/queries';
import { useRuns } from '@/lib/runs';
import { forgetStepsSent, syncSteps, useStepsState } from '@/lib/steps';

const EVERY_MS = 5 * 60_000;

/**
 * Keeps the day's calories burned in step with the steps the phone counts: when the app is
 * opened or comes back to the front, every few minutes while it is open, and after a run.
 * Shows nothing. Mounted once, for a signed-in user.
 */
export function StepSync() {
  const { state } = useStepsState();
  const weightKg = useLatestWeightKg();
  const { runs, loaded } = useRuns();
  const { mutateAsync } = useSetPhoneSteps();

  // The newest values, without restarting the timers each time one changes.
  const latest = useRef({ weightKg, runs, mutateAsync });
  useEffect(() => {
    latest.current = { weightKg, runs, mutateAsync };
  });

  useEffect(() => forgetStepsSent, []);

  // A finished run changes which steps earn calories.
  const runCount = runs.length;

  useEffect(() => {
    if (state !== 'on' || !loaded) return;
    const sync = () => syncSteps(latest.current.weightKg, latest.current.runs, day => latest.current.mutateAsync(day));
    sync();
    const timer = setInterval(sync, EVERY_MS);
    const sub = AppState.addEventListener('change', s => s === 'active' && sync());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [state, loaded, runCount, weightKg]);

  return null;
}
