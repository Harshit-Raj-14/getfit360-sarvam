import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatKm, KIND_LIST, KINDS, type RunKind } from '@/lib/run';
import { useTracking } from '@/lib/runTracker';
import { radius, useTheme } from '@/theme';
import { tap } from './Button';
import { T } from './T';

/**
 * The way into live tracking, first on the Activity and Add activity screens: one tap starts
 * a run, a walk or a bike ride. While one is being tracked it shows how far it has got and leads back to it.
 */
export function TrackCard() {
  const { c } = useTheme();
  const t = useTracking();

  if (t.status !== 'idle') {
    const noun = KINDS[t.kind].noun;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Your ${noun} is being tracked. Open it`}
        onPress={() => {
          tap();
          router.push('/run');
        }}
        style={({ pressed }) => [styles.card, styles.row, { backgroundColor: c.brand, opacity: pressed ? 0.85 : 1 }]}
      >
        <MaterialCommunityIcons name={KINDS[t.kind].icon} size={28} color={c.onBrand} />
        <View style={{ flex: 1 }}>
          <T v="strong" style={{ color: c.onBrand }}>
            {t.status === 'paused' ? `Your ${noun} is paused` : `Tracking your ${noun}`}
          </T>
          <T v="small" num style={{ color: c.onBrand, opacity: 0.9 }}>
            {formatKm(t.distanceM)} km so far · tap to open
          </T>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={22} color={c.onBrand} />
      </Pressable>
    );
  }

  const start = (kind: RunKind) => {
    tap();
    router.push({ pathname: '/run', params: { kind } });
  };

  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <View style={{ gap: 2 }}>
        <T v="strong">Track a run, walk or ride</T>
        <T v="caption" color="textMuted">
          Live distance, time and pace, with your route drawn as you go
        </T>
      </View>
      <View style={styles.row}>
        {KIND_LIST.map(k => (
          <Kind key={k} kind={k} onPress={() => start(k)} />
        ))}
      </View>
    </View>
  );
}

function Kind({ kind, onPress }: { kind: RunKind; onPress: () => void }) {
  const { c } = useTheme();
  const { icon, label, noun } = KINDS[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Track a ${noun}`}
      onPress={onPress}
      style={({ pressed }) => [styles.kind, { backgroundColor: c.brandSoft, opacity: pressed ? 0.7 : 1 }]}
    >
      {/* As in Button: Android can measure bold text a little short and then break or drop its end
          ("Walk" shown as "Wal"). So the label is not sized to its own letters: it takes the width
          of the button and centres itself, with the icon as part of the same line. */}
      <T v="strong" color="brand" center textBreakStrategy="simple" style={styles.kindTitle}>
        <MaterialCommunityIcons name={icon} size={22} color={c.brand} />
        {'  '}
        {label}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: 18, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  kind: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, paddingHorizontal: 8, borderRadius: radius.md },
  kindTitle: { flexGrow: 1, flexShrink: 1 },
});
