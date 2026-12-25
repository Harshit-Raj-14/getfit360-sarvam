import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { type ColorName, useTheme } from '@/theme';
import { T } from './T';

const MARKER_WIDTH = 48;

interface Props {
  /** 0..1 along the bar. */
  position: number;
  /** The number shown on the marker. */
  marker: string;
  /** Where each of the five steps starts. */
  labels: string[];
  colors: ColorName[];
  /** A line under the scale, e.g. what the numbers are measured in. */
  caption?: string;
}

/** A five-colour scale with a marker that springs to where the food sits on it. */
export function LevelMeter({ position, marker, labels, colors, caption }: Props) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const [x] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!width) return;
    Animated.spring(x, { toValue: position * width, friction: 7, tension: 50, useNativeDriver: true }).start();
  }, [position, width, x]);

  return (
    <View style={styles.wrap} accessibilityLabel={`${marker} per 100 grams`}>
      <View onLayout={e => setWidth(e.nativeEvent.layout.width)}>
        <Animated.View style={[styles.marker, { transform: [{ translateX: x }], opacity: width ? 1 : 0 }]}>
          <T v="caption" color="textMuted" num>
            {marker}
          </T>
          <View style={[styles.pointer, { borderTopColor: c.text }]} />
        </Animated.View>
        <View style={styles.bar}>
          {colors.map((color, i) => (
            <View key={i} style={[styles.step, { backgroundColor: c[color] }]} />
          ))}
        </View>
      </View>
      <View style={styles.labels}>
        {labels.map((label, i) => (
          <T key={i} v="caption" color="textFaint" num style={styles.label}>
            {label}
          </T>
        ))}
      </View>
      {caption && (
        <T v="caption" color="textFaint">
          {caption}
        </T>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4, paddingTop: 2 },
  marker: { width: MARKER_WIDTH, marginLeft: -MARKER_WIDTH / 2, alignItems: 'center', marginBottom: 2 },
  pointer: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  bar: { flexDirection: 'row', gap: 2, height: 10, borderRadius: 5, overflow: 'hidden' },
  step: { flex: 1 },
  labels: { flexDirection: 'row', gap: 2 },
  label: { flex: 1, fontSize: 11 },
});
