import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from '@/theme';

const DURATION_MS = 650;

/** Eases the drawn value towards `target` so the ring sweeps rather than jumps. */
export function useEased(target: number): number {
  const [value, setValue] = useState(0);
  const current = useRef(0);

  useEffect(() => {
    const from = current.current;
    const start = Date.now();
    let frame: number;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / DURATION_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      current.current = from + (target - from) * eased;
      setValue(current.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return value;
}

interface Props {
  /** 0..1; values above 1 draw a full ring in the "over" colour. */
  progress: number;
  size: number;
  stroke: number;
  color: string;
  /** Also fills the inside like a liquid, to the same level as the ring. */
  liquid?: boolean;
  children?: React.ReactNode;
}

export function Ring({ progress, size, stroke, color, liquid, children }: Props) {
  const { c } = useTheme();
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const over = progress > 1;
  const drawn = useEased(Math.max(0, Math.min(1, progress)));

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {liquid && drawn > 0 && <Liquid ring={size} size={size - 2 * stroke - LIQUID_GAP * 2} level={drawn} color={over ? c.danger : color} />}
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.track} strokeWidth={stroke} fill="none" />
        {drawn > 0 && (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={over ? c.danger : color}
            strokeWidth={stroke}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={circumference * (1 - drawn)}
          />
        )}
      </Svg>
      {children}
    </View>
  );
}

/** Space left between the ring and the liquid inside it. */
const LIQUID_GAP = 4;
/** Faint, so whatever is written in the ring stays easy to read. */
const LIQUID_OPACITY = 0.18;
const WAVE_STEPS = 24;

/**
 * A disc filled from the bottom up to `level` (0..1), with a wavy surface. The wave moves
 * along as the level changes, so the liquid sloshes while it rises or falls and rests after.
 */
function Liquid({ ring, size, level, color }: { ring: number; size: number; level: number; color: string }) {
  const top = size * (1 - level);
  // Flat when empty or full, so the surface never shows above the brim.
  const height = size * 0.03 * Math.min(1, level * 8, (1 - level) * 8);
  const phase = level * Math.PI * 6;

  let d = `M0 ${size}`;
  for (let i = 0; i <= WAVE_STEPS; i++) {
    const x = (size * i) / WAVE_STEPS;
    const y = top + height * Math.sin((i / WAVE_STEPS) * Math.PI * 3 + phase);
    d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  d += ` L${size} ${size} Z`;

  const inset = (ring - size) / 2;
  return (
    <View style={{ position: 'absolute', left: inset, top: inset, width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}>
      <Svg width={size} height={size}>
        <Path d={d} fill={color} fillOpacity={LIQUID_OPACITY} />
      </Svg>
    </View>
  );
}
