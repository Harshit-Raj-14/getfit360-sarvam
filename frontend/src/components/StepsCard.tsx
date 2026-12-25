import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { openStepsSettings, turnStepsOn, useStepsState } from '@/lib/steps';
import { toast } from '@/lib/toast';
import { useTheme } from '@/theme';
import { Button } from './Button';
import { T } from './T';
import { Card } from './ui';

/**
 * The way to switch on automatic step counting, on the Activity screen. Kept off Today, where
 * it took too much room. Gone once counting is on, and never shown on a phone that cannot count.
 * What is read, and why, is said before the phone asks for the permission.
 */
export function StepsCard() {
  const { c } = useTheme();
  const { state, ready } = useStepsState();
  const [starting, setStarting] = useState(false);

  if (!ready || state === 'on' || state === 'unsupported') return null;

  async function start() {
    setStarting(true);
    const result = await turnStepsOn();
    setStarting(false);
    // On Android the phone only starts keeping steps for the app now, so the day begins at zero.
    if (result === 'on') toast(Platform.OS === 'android' ? 'Step counting is on. Your steps are counted from now.' : 'Step counting is on');
  }

  return (
    <Card style={{ gap: 10 }}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: c.brandSoft }]}>
          <Ionicons name="footsteps" size={18} color={c.brand} />
        </View>
        <T v="strong" style={{ flex: 1 }}>
          Count my steps automatically
        </T>
      </View>
      <T v="small" color="textMuted">
        {state === 'off'
          ? 'Your phone counts your steps all day. Turn this on and GetFit 360 adds them, and the calories they burn, to your day. It reads your step count and nothing else.'
          : state === 'denied'
            ? 'GetFit 360 is not allowed to read your steps yet. Allow it in Settings, then try again.'
            : 'Reading steps needs the Health Connect app from Google, installed and up to date.'}
      </T>
      <View style={styles.actions}>
        <Button title={state === 'off' ? 'Start counting steps' : 'Try again'} icon="footsteps-outline" small loading={starting} onPress={start} />
        {state === 'denied' && <Button title="Open settings" variant="secondary" small onPress={openStepsSettings} />}
        {state === 'off' && <Button title="Privacy policy" variant="ghost" small onPress={() => router.push('/privacy')} />}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
