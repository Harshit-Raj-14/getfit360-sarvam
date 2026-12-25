import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { T } from '@/components/T';
import { useSettings, useWaterActions } from '@/hooks/queries';
import { today } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { clearShownCalls, LOUD_REMINDER_MS } from '@/lib/reminders';
import { startRingtone } from '@/lib/sounds';

const GLASS_ML = 250;

/**
 * The "incoming call" water reminder: a full-screen call lookalike inside the app.
 * It is not a real phone call; answering logs a glass of water.
 */
export default function WaterCall() {
  const { add } = useWaterActions();
  // The preview from the reminders screen says whether to ring, from the switch as it is there now, not yet saved.
  const params = useLocalSearchParams<{ sound?: string }>();
  const settings = useSettings();
  const ring = params.sound !== undefined ? params.sound === '1' : settings.data ? settings.data.waterReminderSound !== false : null;

  // The notification that brought the call up would ring on over this screen: it is taken down, and the screen rings instead.
  useEffect(() => {
    clearShownCalls();
  }, []);

  // Rings until answered, put off or rung off; unless the user switched the sound off.
  useEffect(() => {
    if (ring !== true || Platform.OS === 'web') return;
    return startRingtone();
  }, [ring]);

  // Buzz like a ringing phone while the screen is up.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const ring = () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    ring();
    const timer = setInterval(ring, 1500);
    return () => clearInterval(timer);
  }, []);

  // A call nobody answers rings off by itself, like a real one: the screen closes and the buzzing stops with it.
  useEffect(() => {
    const end = setTimeout(() => (router.canGoBack() ? goBack() : router.replace('/')), LOUD_REMINDER_MS);
    return () => clearTimeout(end);
  }, []);

  const leave = () => (router.canGoBack() ? goBack() : router.replace('/'));

  function answer() {
    add.mutate({ amountMl: GLASS_ML, logDate: today() }, { onSettled: leave });
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <T v="small" style={styles.dim}>
          Incoming call
        </T>
        <View style={styles.avatar}>
          <Ionicons name="water" size={56} color="#62A5E3" />
        </View>
        <T v="display" style={styles.white}>
          Water
        </T>
        <T style={styles.dim}>It&apos;s been a while. Time for a glass.</T>
      </View>

      <View style={styles.actions}>
        <CallButton label="Not now" icon="close" color="#E5484D" onPress={leave} />
        <CallButton label={`Drank ${GLASS_ML} ml`} icon="checkmark" color="#30A46C" onPress={answer} disabled={add.isPending} />
      </View>
    </SafeAreaView>
  );
}

function CallButton({
  label,
  icon,
  color,
  onPress,
  disabled,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <View style={{ alignItems: 'center', gap: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.button, { backgroundColor: color, opacity: pressed || disabled ? 0.7 : 1 }]}
      >
        <Ionicons name={icon} size={34} color="#fff" />
      </Pressable>
      <T v="small" style={styles.white}>
        {label}
      </T>
    </View>
  );
}

// A call screen is dark in both themes, like the phone's own.
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0B1220', justifyContent: 'space-between', paddingVertical: 48 },
  top: { alignItems: 'center', gap: 12, marginTop: 48 },
  avatar: {
    width: 128,
    height: 128,
    borderRadius: 64,
    backgroundColor: '#16233A',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 16,
  },
  white: { color: '#FFFFFF' },
  dim: { color: '#9FB0C8' },
  actions: { flexDirection: 'row', justifyContent: 'space-evenly', marginBottom: 24 },
  button: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
});
