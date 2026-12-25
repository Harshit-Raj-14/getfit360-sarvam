import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOfflineStatus } from '@/lib/offline';
import { useTheme } from '@/theme';
import { T } from './T';

/** Clears the tab bar and a screen's pinned footer button. */
const ABOVE_FOOTER = 92;

/** A floating note while offline, or while changes made offline are still to be sent. */
export function OfflineBanner() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { online, pending, syncing } = useOfflineStatus();
  if (online && pending === 0) return null;

  const waiting = `${pending} ${pending === 1 ? 'change' : 'changes'}`;
  const text = !online
    ? pending > 0
      ? `Offline · ${waiting} will be sent later`
      : 'Offline · showing saved data'
    : syncing
      ? `Sending ${waiting}…`
      : `${waiting} waiting to be sent`;

  return (
    <View pointerEvents="none" style={[styles.wrap, { bottom: insets.bottom + ABOVE_FOOTER }]} accessibilityRole="alert">
      <View style={[styles.pill, { backgroundColor: c.text }]}>
        <Ionicons name={online ? 'sync-outline' : 'cloud-offline-outline'} size={15} color={c.bg} />
        <T v="caption" color="bg">
          {text}
        </T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 32, borderRadius: 16 },
});
