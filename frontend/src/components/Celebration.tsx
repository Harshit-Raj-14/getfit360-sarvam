import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { CELEBRATION_MS, type CelebrationKind, useCelebration } from '@/lib/celebrate';
import { type ColorName, useTheme } from '@/theme';
import { T } from './T';

/** What is said for each goal, and the badge above it. */
const WORDS: Record<CelebrationKind, { title: string; line: string; icon: keyof typeof Ionicons.glyphMap; color: ColorName }> = {
  water: { title: 'Water goal reached', line: "Nicely done. That is all of today's water.", icon: 'water', color: 'carbs' },
  calories: { title: 'Calorie goal reached', line: "Nicely done. You have eaten what today's plan asked for.", icon: 'flame', color: 'fire' },
};

/** A number from 0 to 1 that is always the same for the same piece, so the show is scattered but steady. */
const scatter = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** The blues of the water, and the glint on each drop. */
const SHADES = ['#3B9BE8', '#7CC4F7', '#B9E2FF'];

/** One drop of the spray: where it falls, when it sets off, how fast and how big. */
const SPRAY = Array.from({ length: 46 }, (_, i) => {
  const start = scatter(i, 1) * 0.42;
  return {
    across: scatter(i, 2),
    start,
    end: Math.min(1, start + 0.38 + scatter(i, 3) * 0.2),
    size: 9 + scatter(i, 4) * 13,
    drift: (scatter(i, 5) - 0.5) * 70,
    shade: SHADES[i % SHADES.length],
  };
});

const CONFETTI_COLORS = ['#1F9D6B', '#F2B93B', '#E8663C', '#3B9BE8', '#B565A7', '#F26D8F'];

/** One piece of confetti: the way it flies out, how far, how it spins, and its shape. */
const CONFETTI = Array.from({ length: 70 }, (_, i) => {
  const angle = scatter(i, 6) * Math.PI * 2;
  const reach = 0.35 + scatter(i, 7) * 0.65;
  return {
    // Mostly sideways and up: what goes up comes down again below.
    dx: Math.cos(angle) * reach,
    up: 0.25 + Math.abs(Math.sin(angle)) * reach * 0.75,
    spin: (scatter(i, 8) - 0.5) * 1440,
    width: 7 + scatter(i, 9) * 6,
    height: 10 + scatter(i, 10) * 9,
    round: i % 4 === 0,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    late: scatter(i, 11) * 0.06,
  };
});

/**
 * A goal reached: its words for two seconds, with a show behind them. Water gets a spray of
 * shining drops falling the height of the screen; calories get a burst of confetti from the
 * middle. Mounted once, in the root layout; touches pass through it.
 */
export function Celebration() {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const playing = useCelebration();
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!playing) return;
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: CELEBRATION_MS, easing: Easing.linear, useNativeDriver: true }).start();
  }, [playing, progress]);

  if (!playing) return null;
  const words = WORDS[playing.kind];

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityRole="alert" accessibilityLabel={words.title}>
      {playing.kind === 'water' &&
        SPRAY.map((drop, i) => (
          <Animated.View
            key={i}
            style={[
              styles.piece,
              {
                left: drop.across * (width - drop.size),
                opacity: progress.interpolate({
                  inputRange: [drop.start, drop.start + 0.04, drop.end - 0.06, drop.end],
                  outputRange: [0, 1, 1, 0],
                  extrapolate: 'clamp',
                }),
                transform: [
                  // Gathering speed as it falls.
                  {
                    translateY: progress.interpolate({
                      inputRange: [drop.start, (drop.start + drop.end) / 2, drop.end],
                      outputRange: [-40, height * 0.36, height + 40],
                      extrapolate: 'clamp',
                    }),
                  },
                  { translateX: progress.interpolate({ inputRange: [drop.start, drop.end], outputRange: [0, drop.drift], extrapolate: 'clamp' }) },
                ],
              },
            ]}
          >
            {/* A square with one sharp corner, stood on its point: a drop. */}
            <View style={[styles.tear, { width: drop.size, height: drop.size, borderRadius: drop.size / 2, backgroundColor: drop.shade }]}>
              <View style={[styles.glint, { width: drop.size * 0.28, height: drop.size * 0.28, borderRadius: drop.size * 0.14 }]} />
            </View>
          </Animated.View>
        ))}

      {playing.kind === 'calories' &&
        CONFETTI.map((bit, i) => (
          <Animated.View
            key={i}
            style={[
              styles.piece,
              {
                left: width / 2 - bit.width / 2,
                top: height * 0.45,
                width: bit.width,
                height: bit.round ? bit.width : bit.height,
                borderRadius: bit.round ? bit.width / 2 : 2,
                backgroundColor: bit.color,
                opacity: progress.interpolate({ inputRange: [bit.late, bit.late + 0.03, 0.8, 1], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' }),
                transform: [
                  // Out fast, then slowing: the burst.
                  {
                    translateX: progress.interpolate({
                      inputRange: [bit.late, 0.3, 1],
                      outputRange: [0, bit.dx * width * 0.5, bit.dx * width * 0.62],
                      extrapolate: 'clamp',
                    }),
                  },
                  // Up with the burst, then down past where it began: the fall.
                  {
                    translateY: progress.interpolate({
                      inputRange: [bit.late, 0.26, 0.42, 1],
                      outputRange: [0, -bit.up * height * 0.42, -bit.up * height * 0.4, height * 0.62],
                      extrapolate: 'clamp',
                    }),
                  },
                  { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${bit.spin}deg`] }) },
                ],
              },
            ]}
          />
        ))}

      <View style={styles.centre}>
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: c.surface,
              opacity: progress.interpolate({ inputRange: [0, 0.08, 0.88, 1], outputRange: [0, 1, 1, 0] }),
              transform: [{ scale: progress.interpolate({ inputRange: [0, 0.1, 0.16, 1], outputRange: [0.7, 1.06, 1, 1] }) }],
            },
          ]}
        >
          <View style={[styles.badge, { backgroundColor: c[words.color] }]}>
            <Ionicons name={words.icon} size={30} color="#FFFFFF" />
          </View>
          <T v="title" center>
            {words.title}
          </T>
          <T center color="textMuted">
            {words.line}
          </T>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  piece: { position: 'absolute', top: 0 },
  tear: { borderTopLeftRadius: 0, transform: [{ rotate: '45deg' }], alignItems: 'flex-end', justifyContent: 'flex-end' },
  glint: { backgroundColor: '#FFFFFF', opacity: 0.85, marginRight: '22%', marginBottom: '22%' },
  centre: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: 32 },
  card: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 28,
    paddingVertical: 26,
    borderRadius: 28,
    maxWidth: 340,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  badge: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
});
