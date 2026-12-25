import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** How tall the waves on the top edge are. */
const WAVE = 8;
/** Waves across the width of the panel. */
const WAVES_ACROSS = 2;

/** The fill's outline: a gently wavy top edge at `top`, straight down the sides and along the bottom. */
function fillPath(width: number, height: number, top: number): string {
  const steps = 48;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const x = (width * i) / steps;
    const y = top + (WAVE / 2) * (1 - Math.sin((x / width) * Math.PI * 2 * WAVES_ACROSS));
    d += `${i === 0 ? 'M' : ' L'}${x.toFixed(1)} ${y.toFixed(2)}`;
  }
  return `${d} L${width} ${height} L0 ${height} Z`;
}

/**
 * A light, still fill rising from the bottom of the panel it is put in to `level` (0..1), its
 * top a little wavy. The water tile's fill moves; this one does not. It fills its parent,
 * which must clip it (`overflow: 'hidden'`).
 */
export function BurnFill({ level, color }: { level: number; color: string }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const full = Math.max(0, Math.min(1, level));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={e => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      {size && full > 0 && (
        <Svg width={size.width} height={size.height}>
          {/* Full: the waves sit above the top, so the whole panel is filled. */}
          <Path d={fillPath(size.width, size.height, full >= 1 ? -WAVE : (1 - full) * size.height - WAVE / 2)} fill={color} fillOpacity={0.16} />
        </Svg>
      )}
    </View>
  );
}
