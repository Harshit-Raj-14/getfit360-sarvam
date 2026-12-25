import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/** How tall the waves on the surface are. */
const WAVE = 12;
/** Waves across the width of the panel. Whole numbers only, so the moving surface joins up with itself. */
const WAVES_ACROSS = 2;

/** A strip of waves twice as wide as the panel, so it can slide a full width and look endless. */
function wavePath(width: number, crest: number, closed: boolean): string {
  const steps = 64;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const x = (2 * width * i) / steps;
    const y = WAVE / 2 - crest * Math.sin((x / width) * Math.PI * 2 * WAVES_ACROSS);
    d += `${i === 0 ? 'M' : ' L'}${x.toFixed(1)} ${y.toFixed(2)}`;
  }
  return closed ? `${d} L${2 * width} ${WAVE} L0 ${WAVE} Z` : d;
}

/**
 * Water filling the panel it is put in, from the bottom up to `level` (0..1): deeper blue
 * towards the bottom, two layers of waves drifting across the surface in opposite directions,
 * and a line of light on the crest. The level springs to each new value. It fills its parent,
 * which must clip it (`overflow: 'hidden'`); all of the movement runs off the JS thread.
 */
export function WaterFill({ level, color }: { level: number; color: string }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [rise] = useState(() => new Animated.Value(0));
  const [front] = useState(() => new Animated.Value(0));
  const [back] = useState(() => new Animated.Value(0));
  const poured = useRef(false);

  // The waves never stop: one layer drifts left, the slower one behind it drifts right.
  useEffect(() => {
    const drift = Animated.parallel([
      Animated.loop(Animated.timing(front, { toValue: 1, duration: 3400, easing: Easing.linear, useNativeDriver: true })),
      Animated.loop(Animated.timing(back, { toValue: 1, duration: 5600, easing: Easing.linear, useNativeDriver: true })),
    ]);
    drift.start();
    return () => drift.stop();
  }, [front, back]);

  const height = size?.height ?? 0;
  useEffect(() => {
    if (!height) return;
    const full = Math.max(0, Math.min(1, level));
    // Empty: below the panel altogether. Full: the waves are off the top, so the panel is all water.
    const to = full <= 0 ? height + WAVE : (1 - full) * height - WAVE;
    if (!poured.current) {
      poured.current = true;
      rise.setValue(height + WAVE);
    }
    Animated.spring(rise, { toValue: to, friction: 6, tension: 30, useNativeDriver: true }).start();
  }, [level, height, rise]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={e => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      {size && (
        <Animated.View style={{ transform: [{ translateY: rise }] }}>
          <View style={{ height: WAVE }}>
            <Animated.View style={[styles.strip, { transform: [{ translateX: back.interpolate({ inputRange: [0, 1], outputRange: [-size.width, 0] }) }] }]}>
              <Svg width={size.width * 2} height={WAVE}>
                <Path d={wavePath(size.width, -3.5, true)} fill={color} fillOpacity={0.22} />
              </Svg>
            </Animated.View>
            <Animated.View style={[styles.strip, { transform: [{ translateX: front.interpolate({ inputRange: [0, 1], outputRange: [0, -size.width] }) }] }]}>
              <Svg width={size.width * 2} height={WAVE}>
                <Path d={wavePath(size.width, 4, true)} fill={color} fillOpacity={0.34} />
                {/* Light on the crest. */}
                <Path d={wavePath(size.width, 4, false)} stroke="#FFFFFF" strokeOpacity={0.6} strokeWidth={1.5} fill="none" />
              </Svg>
            </Animated.View>
          </View>
          {/* Taller than the panel, so the spring can overshoot without showing a gap underneath. */}
          <Svg width={size.width} height={size.height + 40}>
            <Defs>
              <LinearGradient id="depth" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={color} stopOpacity={0.34} />
                <Stop offset="1" stopColor={color} stopOpacity={0.55} />
              </LinearGradient>
            </Defs>
            <Rect width={size.width} height={size.height + 40} fill="url(#depth)" />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { position: 'absolute', left: 0, top: 0 },
});
