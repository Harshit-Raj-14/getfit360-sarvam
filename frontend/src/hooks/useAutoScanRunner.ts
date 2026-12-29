import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useSettings } from '@/hooks/queries';
import { autoScanAvailable, scanGallery, useAutoScan, watchGallery } from '@/lib/autoScan';
import { DEFAULT_MEAL_TIMES } from '@/lib/reminders';

/**
 * Looks for meals in new camera photos when the app opens, whenever it comes back to the
 * front, and when a photo is added while it is open: phones let an app see new photos only
 * while it is open. Does nothing unless the user has switched auto-scan on. Only for a
 * signed-in user: it asks for their settings.
 */
export function useAutoScanRunner() {
  const settings = useSettings();
  const { enabled } = useAutoScan();
  // The user's meal times decide which meal a photo goes under. They are read when a meal is
  // found, not waited for: a photo just taken is looked at the moment the app opens.
  const mealTimes = useRef(DEFAULT_MEAL_TIMES);
  useEffect(() => {
    mealTimes.current = settings.data?.mealTimes ?? DEFAULT_MEAL_TIMES;
  });

  useEffect(() => {
    // The gallery is watched only while the user wants it: on Android the watching itself can
    // close the app if the phone's photo storage drops out for a moment.
    if (!autoScanAvailable || !enabled) return;
    const scan = () => scanGallery(mealTimes.current);
    scan();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') scan();
    });
    const unwatch = watchGallery(() => {
      if (AppState.currentState === 'active') scan();
    });
    return () => {
      sub.remove();
      unwatch();
    };
  }, [enabled]);
}
