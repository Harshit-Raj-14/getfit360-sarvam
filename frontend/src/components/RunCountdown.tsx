import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { KINDS, type RunKind } from '@/lib/run';
import { useTheme } from '@/theme';
import { T } from './T';

const FROM = 3;

/** Covers the screen before a run: a runner on the spot and "3, 2, 1, GO". */
export function RunCountdown({ onDone, kind = 'run' }: { onDone: () => void; kind?: RunKind }) {
  const { c } = useTheme();
  // FROM … 1, then 0 for "GO".
  const [count, setCount] = useState(FROM);
  const bounce = useState(() => new Animated.Value(0))[0];
  const pop = useState(() => new Animated.Value(0))[0];
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    const running = Animated.loop(
      Animated.sequence([
        Animated.timing(bounce, { toValue: 1, duration: 230, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(bounce, { toValue: 0, duration: 230, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    );
    running.start();
    return () => running.stop();
  }, [bounce]);

  useEffect(() => {
    pop.setValue(0);
    Animated.timing(pop, { toValue: 1, duration: 320, easing: Easing.out(Easing.back(2)), useNativeDriver: true }).start();
    if (Platform.OS !== 'web') {
      (count === 0
        ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      ).catch(() => {});
    }
    // "GO" stays up for a moment before the run screen shows.
    const timer = setTimeout(() => (count === 0 ? done.current() : setCount(count - 1)), count === 0 ? 600 : 1000);
    return () => clearTimeout(timer);
  }, [count, pop]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: c.brand }]} accessibilityLiveRegion="assertive">
      <Animated.View
        style={{
          transform: [
            { translateY: bounce.interpolate({ inputRange: [0, 1], outputRange: [0, -18] }) },
            { rotate: bounce.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-6deg'] }) },
          ],
        }}
      >
        <MaterialCommunityIcons name={KINDS[kind].icon} size={120} color={c.onBrand} />
      </Animated.View>
      <View style={[styles.ground, { backgroundColor: c.onBrand }]} />
      <Animated.View style={{ opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }}>
        <T style={[styles.count, { color: c.onBrand }]} num>
          {count === 0 ? 'GO' : count}
        </T>
      </Animated.View>
      <T style={{ color: c.onBrand, opacity: 0.85 }}>{count === 0 ? `Have a good ${kind}` : 'Get ready'}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  ground: { width: 96, height: 4, borderRadius: 2, opacity: 0.35, marginBottom: 24 },
  count: { fontSize: 112, lineHeight: 124, fontWeight: '800', letterSpacing: -2 },
});
