import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, type GestureResponderEvent, type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import type { Allergen, HealthConditions, HealthLevel } from '@/api/types';
import { ALLERGEN_OPTIONS, CONDITION_OPTIONS, LEVELS } from '@/lib/health';
import { type ColorName, radius, useTheme } from '@/theme';
import { tap } from './Button';
import { T } from './T';

/** The food allergies to pick from, as chips: as many as apply. */
export function AllergyChips({ value, onChange }: { value: Allergen[]; onChange: (next: Allergen[]) => void }) {
  const { c } = useTheme();
  return (
    <View style={styles.chips}>
      {ALLERGEN_OPTIONS.map(a => {
        const on = value.includes(a.value);
        return (
          <Pressable
            key={a.value}
            accessibilityRole="checkbox"
            accessibilityLabel={a.label}
            accessibilityState={{ checked: on }}
            onPress={() => {
              tap();
              onChange(on ? value.filter(v => v !== a.value) : [...value, a.value]);
            }}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: on ? c.dangerSoft : c.surface, borderColor: on ? c.danger : c.border, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <T style={styles.emoji}>{a.emoji}</T>
            <T v="label" style={{ color: on ? c.danger : c.text }}>
              {a.label}
            </T>
            {on && <Ionicons name="close" size={14} color={c.danger} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const LEVEL_COLOR: Record<HealthLevel, ColorName> = { low: 'carbs', normal: 'brand', high: 'danger' };
const LEVEL_LABEL: Record<HealthLevel, string> = { low: 'Low', normal: 'Normal', high: 'High' };

/**
 * Low, normal or high, as a switch with three places: tap a place, or slide the knob left or
 * right. The knob takes the level's colour.
 */
export function LevelSwitch({ value, onChange, label }: { value: HealthLevel; onChange: (next: HealthLevel) => void; label: string }) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  // The track's inside, past its padding, in three equal places.
  const third = Math.max(width - 6, 0) / 3;
  const index = LEVELS.indexOf(value);
  const [x] = useState(() => new Animated.Value(0));
  // Where the finger and the knob were when a slide started.
  const slide = useRef({ pageX: 0, from: 0 });

  useEffect(() => {
    Animated.spring(x, { toValue: index * third, useNativeDriver: true, speed: 20, bounciness: 6 }).start();
  }, [index, third, x]);

  const clamp = (offset: number) => Math.min(Math.max(offset, 0), third * 2);
  const slideTo = (e: GestureResponderEvent) => clamp(slide.current.from + e.nativeEvent.pageX - slide.current.pageX);

  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: LEVEL_LABEL[value] }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => {
        const next = index + (e.nativeEvent.actionName === 'increment' ? 1 : -1);
        if (next >= 0 && next < LEVELS.length) onChange(LEVELS[next]);
      }}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: c.surfaceAlt }]}
      // A sideways slide moves the knob; an up-and-down one is left to scroll the screen.
      onMoveShouldSetResponderCapture={e => Math.abs(e.nativeEvent.pageX - slide.current.pageX) > 6}
      onStartShouldSetResponderCapture={e => {
        slide.current = { pageX: e.nativeEvent.pageX, from: index * third };
        return false;
      }}
      onResponderTerminationRequest={() => false}
      onResponderMove={e => x.setValue(slideTo(e))}
      onResponderRelease={e => {
        const next = Math.round(slideTo(e) / (third || 1));
        if (next !== index) {
          tap();
          onChange(LEVELS[next]);
        } else {
          Animated.spring(x, { toValue: index * third, useNativeDriver: true }).start();
        }
      }}
    >
      {width > 0 && (
        <Animated.View style={[styles.knob, { width: third, backgroundColor: c[LEVEL_COLOR[value]], transform: [{ translateX: x }] }]} />
      )}
      {LEVELS.map(level => (
        <Pressable
          key={level}
          accessible={false}
          onPress={() => {
            if (level === value) return;
            tap();
            onChange(level);
          }}
          style={styles.place}
        >
          <T v="label" center style={{ color: level === value ? c.onBrand : c.textMuted }}>
            {LEVEL_LABEL[level]}
          </T>
        </Pressable>
      ))}
    </View>
  );
}

/** Each health level the app asks about, with its switch. Normal unless the user moves it. */
export function HealthLevels({ value, onChange }: { value: HealthConditions; onChange: (next: HealthConditions) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 10 }}>
      {CONDITION_OPTIONS.map(cond => (
        <View key={cond.value} style={[styles.level, { backgroundColor: c.surface }]}>
          <View style={styles.levelHead}>
            <T style={styles.emoji}>{cond.emoji}</T>
            <View style={{ flex: 1 }}>
              <T v="strong">{cond.label}</T>
              <T v="caption" color="textMuted">
                {cond.hint}
              </T>
            </View>
          </View>
          <LevelSwitch label={cond.label} value={value[cond.value] ?? 'normal'} onChange={level => onChange({ ...value, [cond.value]: level })} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 40, borderRadius: 20, borderWidth: 1 },
  emoji: { fontSize: 18, lineHeight: 24 },
  track: { flexDirection: 'row', height: 42, borderRadius: 21, padding: 3 },
  knob: { position: 'absolute', top: 3, left: 3, bottom: 3, borderRadius: 18 },
  place: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  level: { gap: 12, padding: 14, borderRadius: radius.md },
  levelHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
