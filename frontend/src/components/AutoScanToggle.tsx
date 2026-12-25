import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Switch } from 'react-native';
import type { MealTimes } from '@/api/types';
import { useSettings } from '@/hooks/queries';
import { autoScanAvailable, scanGallery, shouldOfferAutoScan, turnOffAutoScan, turnOnAutoScan, useAutoScan } from '@/lib/autoScan';
import { ask } from '@/lib/confirm';
import { clockTime } from '@/lib/dates';
import { DEFAULT_MEAL_TIMES } from '@/lib/reminders';
import { toast } from '@/lib/toast';
import { useTheme } from '@/theme';
import { tap } from './Button';
import { T } from './T';

/** Says what auto-scan does, then asks for the photos. True when it is now on. */
async function askToTurnOn(mealTimes: MealTimes): Promise<boolean> {
  const yes = await ask(
    'Auto-read food photos from gallery?',
    'Forgot to snap your meal in the app? GetFit 360 can look at the photos you took with your camera today and yesterday. ' +
      'Your phone checks each one for food first, so other photos never leave it. ' +
      'When it finds a meal, it asks you what to log. Nothing is logged until you add it.',
    'Turn on',
    'Not now',
  );
  if (!yes) return false;
  const result = await turnOnAutoScan(mealTimes);
  if (result === 'denied') {
    if (await ask('Allow photo access', 'Auto-read needs to see your photos. You can allow it in your phone settings.', 'Open settings', 'Cancel')) {
      Linking.openSettings().catch(() => {});
    }
    return false;
  }
  if (result === 'limited') toast('Allow access to all photos so new meal photos can be found');
  else toast('Auto-read is on. Meals found in your photos will be offered to log');
  return true;
}

/**
 * The switch for auto-scan on the log screen: meals found in the photos taken with the phone's
 * camera. One slim line, out of the way of the camera: it is set once and then left alone. The
 * first time the screen opens it offers to switch it on; while on, each visit looks for new
 * photos. Draws nothing where auto-scan cannot work (a browser, or a build made before it).
 */
export function AutoScanToggle() {
  const { c } = useTheme();
  const { enabled, lastRun } = useAutoScan();
  const [busy, setBusy] = useState(false);
  const mealTimes = useSettings().data?.mealTimes ?? DEFAULT_MEAL_TIMES;

  useEffect(() => {
    if (!autoScanAvailable) return;
    let cancelled = false;
    // Already on: meal photos taken since the app came to the front are looked for now.
    scanGallery(mealTimes);
    shouldOfferAutoScan().then(offer => {
      if (!offer || cancelled) return;
      setBusy(true);
      askToTurnOn(mealTimes).finally(() => setBusy(false));
    });
    return () => {
      cancelled = true;
    };
    // Once per visit to the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!autoScanAvailable) return null;

  async function toggle() {
    tap();
    if (enabled) {
      await turnOffAutoScan();
      toast('Auto-read from gallery is off');
      return;
    }
    setBusy(true);
    try {
      await askToTurnOn(mealTimes);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* The whole line is the target, not only the small switch. */}
      <Pressable accessible={false} disabled={busy} onPress={toggle} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
        <Ionicons name="images-outline" size={16} color={enabled ? c.brand : c.textMuted} />
        <T v="caption" color={enabled ? 'brand' : 'textMuted'} numberOfLines={1} style={{ flex: 1 }}>
          {enabled ? 'Finding meals in your camera photos' : 'Find meals in your camera photos'}
        </T>
        {busy ? (
          <ActivityIndicator size="small" color={c.brand} style={styles.busy} />
        ) : (
          <Switch
            accessibilityLabel="Auto-read food photos from gallery"
            value={enabled}
            onValueChange={toggle}
            trackColor={{ true: c.brand, false: c.track }}
            thumbColor="#FFFFFF"
            style={styles.switch}
          />
        )}
      </Pressable>
      {/* While the app is being built: what the last look through the gallery came to, to see why nothing was found. */}
      {__DEV__ && enabled && lastRun && (
        <T v="caption" color="textFaint" style={styles.report}>
          Last look {clockTime(new Date(lastRun.at).toISOString())}: {lastRun.fresh} new photos, {lastRun.camera} from the camera, {lastRun.food} of food,{' '}
          {lastRun.meals} meals read
          {lastRun.error ? ` · ${lastRun.error}` : ''}
        </T>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28, paddingHorizontal: 4 },
  // Drawn at three quarters of its size: a setting, not the thing the screen is for.
  switch: { transform: [{ scale: 0.75 }], marginVertical: -6, marginRight: -4 },
  busy: { width: 40, height: 20 },
  // Tucked up under the line it reports on.
  report: { paddingHorizontal: 4, marginTop: -8 },
});
