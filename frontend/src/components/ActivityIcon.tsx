import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { ActivityLevel } from '@/api/types';
import { useTheme } from '@/theme';

type Glyph = keyof typeof MaterialCommunityIcons.glyphMap;

const GLYPHS: Record<Exclude<ActivityLevel, 'sedentary'>, Glyph> = {
  light: 'walk',
  moderate: 'run',
  active: 'run-fast',
  very_active: 'weight-lifter',
};

/** A picture for each answer to "How active are you?", in a round badge. */
export function ActivityIcon({ level, selected }: { level: ActivityLevel; selected: boolean }) {
  const { c } = useTheme();
  const color = selected ? c.brand : c.textMuted;
  return (
    <View
      style={{
        width: 46,
        height: 46,
        borderRadius: 23,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: selected ? c.surface : c.surfaceAlt,
      }}
    >
      {level === 'sedentary' ? <AtDesk color={color} /> : <MaterialCommunityIcons name={GLYPHS[level]} size={26} color={color} />}
    </View>
  );
}

/** Someone sitting at a desk with a computer. Drawn here: the icon sets have nothing like it. */
function AtDesk({ color }: { color: string }) {
  return (
    <Svg width={28} height={28} viewBox="0 0 28 28">
      {/* Head and body, leaning a little towards the screen. */}
      <Circle cx={8.5} cy={6} r={2.7} fill={color} />
      <Path d="M8 10.2 L8.4 17 L14 17 L14 23.5" stroke={color} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {/* An arm reaching to the keyboard. */}
      <Path d="M8.6 12 L13.5 13.6" stroke={color} strokeWidth={2.2} strokeLinecap="round" fill="none" />
      {/* The chair: back, seat and leg. */}
      <Path d="M4.4 10.5 L4.4 19.4 L10.5 19.4 M7.4 19.4 L7.4 23.5" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {/* The desk, and the screen on it. */}
      <Path d="M13 15.8 L26 15.8 M24 15.8 L24 23.5" stroke={color} strokeWidth={1.8} strokeLinecap="round" fill="none" />
      <Rect x={17.2} y={7} width={8} height={6} rx={1.1} fill={color} />
      <Path d="M21.2 13 L21.2 15.6" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    </Svg>
  );
}
