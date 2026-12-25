import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { T } from './T';

/**
 * An upright flame on a 100 by 120 grid: its tip in the middle at the top, a smaller tongue
 * licking up on each side, and a round, solid body below for the number. Solid all through:
 * an icon's flame has a hollow middle, and a number vanished into it.
 */
const FLAME_PATH =
  'M50 2 C56 14 62 26 63 40 C67 36 72 31 76 24 C85 38 89 56 87 76 C86 100 70 116 50 116 C30 116 14 100 13 76 C12 58 16 42 24 26 C28 34 32 39 37 42 C38 26 44 14 50 2 Z';
/** Deep red at the tip, through orange, to amber at the foot. */
const FIRE = ['#D92B1A', '#FF5A1F', '#FF9A1F'];
/**
 * A fast day's flame: violet, light at the tip and deepening to the foot, so the white
 * number on its body stays easy to read.
 */
const FAST_FIRE = ['#A68BFF', '#7650EC', '#5333C9'];

/**
 * A logged day's flame, with the day's number inside it when given. Fire coloured (violet
 * for a fast day), or one plain colour in `color` with the number in `numberColor`.
 */
export function DayFlame({
  size,
  day,
  color,
  numberColor = '#FFFFFF',
  fasting,
}: {
  size: number;
  day?: number;
  color?: string;
  numberColor?: string;
  fasting?: boolean;
}) {
  const fire = fasting ? FAST_FIRE : FIRE;
  // SVG ids are global on the web page, so each flame names its own gradient.
  const id = `fire${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View style={{ width: (size * 100) / 120, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={(size * 100) / 120} height={size} viewBox="0 0 100 120" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={fire[0]} />
            <Stop offset="0.55" stopColor={fire[1]} />
            <Stop offset="1" stopColor={fire[2]} />
          </LinearGradient>
        </Defs>
        <Path d={FLAME_PATH} fill={color ?? `url(#${id})`} />
      </Svg>
      {day !== undefined && (
        // The flame is widest near its foot, so the number sits below the middle.
        <T v="label" num center style={{ marginTop: size * 0.32, alignSelf: 'stretch', color: numberColor }}>
          {day}
        </T>
      )}
    </View>
  );
}
