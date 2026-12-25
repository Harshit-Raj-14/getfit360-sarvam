import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { HealthRating, NutriGrade } from '@/api/types';
import { GRADE_COLOR, VERDICTS } from '@/lib/ratingView';
import { useTheme } from '@/theme';
import { useEased } from './Ring';
import { T } from './T';

/** A health rating as its score in its grade's colour: "4.2", with the verdict under it when `word` is set. */
export function ScorePill({ rating, word, small }: { rating: HealthRating; word?: boolean; small?: boolean }) {
  const { c } = useTheme();
  const color = c[GRADE_COLOR[rating.grade]];
  const verdict = VERDICTS[rating.grade].word;
  return (
    <View
      accessibilityLabel={`Rated ${rating.approximate ? 'about ' : ''}${rating.score.toFixed(1)} out of 5, ${verdict}`}
      style={[styles.pill, small && styles.pillSmall, { backgroundColor: color, borderColor: color }]}
    >
      <T v={small ? 'caption' : 'label'} num style={[styles.pillScore, { color: c.onGrade }]}>
        {rating.approximate ? '≈' : ''}
        {rating.score.toFixed(1)}
      </T>
      {word && (
        <View style={[styles.pillWord, { backgroundColor: c.surface }]}>
          <T v="caption" style={{ color, fontSize: 11, lineHeight: 14 }}>
            {verdict}
          </T>
        </View>
      )}
    </View>
  );
}

const DIAL_WIDTH = 220;
const DIAL_STROKE = 16;
const MARKER_RADIUS = DIAL_STROKE / 2 + 4;
/** Room around the arc for the marker and its outline, which stick out past the stroke. */
const DIAL_INSET = MARKER_RADIUS + 4;
const DIAL_RADIUS = DIAL_WIDTH / 2 - DIAL_INSET;
const DIAL_CENTER = { x: DIAL_WIDTH / 2, y: DIAL_RADIUS + DIAL_INSET };
const DIAL_HEIGHT = DIAL_CENTER.y + DIAL_INSET;
const GAP_DEG = 3;

// Where each grade's slice of the 0-to-5 scale starts and ends, worst first (lib/rating.ts).
const SLICES: [NutriGrade, number, number][] = [
  ['E', 0, 1.45],
  ['D', 1.45, 2.45],
  ['C', 2.45, 3.5],
  ['B', 3.5, 4.45],
  ['A', 4.45, 5],
];

/** A point on the dial: 0 is the far left, 5 the far right, over the top. */
function dialPoint(score: number, shiftDeg = 0) {
  const rad = ((180 * (1 - score / 5) + shiftDeg) * Math.PI) / 180;
  return { x: DIAL_CENTER.x + DIAL_RADIUS * Math.cos(rad), y: DIAL_CENTER.y - DIAL_RADIUS * Math.sin(rad) };
}

/** The score on a half-circle dial that runs from red to green; the marker sweeps to its place. */
export function ScoreDial({ rating }: { rating: HealthRating }) {
  const { c } = useTheme();
  const shown = useEased(rating.score);
  const marker = dialPoint(shown);
  const color = c[GRADE_COLOR[rating.grade]];

  return (
    <View
      style={{ width: DIAL_WIDTH, height: DIAL_HEIGHT, alignItems: 'center' }}
      accessibilityLabel={`Rated ${rating.score.toFixed(1)} out of 5`}
    >
      <Svg width={DIAL_WIDTH} height={DIAL_HEIGHT} style={StyleSheet.absoluteFill}>
        {SLICES.map(([grade, from, to], i) => {
          // A small gap between slices; the two outer ends are left whole and rounded off below.
          const a = dialPoint(from, i === 0 ? 0 : -GAP_DEG / 2);
          const b = dialPoint(to, i === SLICES.length - 1 ? 0 : GAP_DEG / 2);
          return (
            <Path
              key={grade}
              d={`M ${a.x} ${a.y} A ${DIAL_RADIUS} ${DIAL_RADIUS} 0 0 1 ${b.x} ${b.y}`}
              stroke={c[GRADE_COLOR[grade]]}
              strokeWidth={DIAL_STROKE}
              fill="none"
            />
          );
        })}
        <Circle cx={dialPoint(0).x} cy={dialPoint(0).y} r={DIAL_STROKE / 2} fill={c.gradeE} />
        <Circle cx={dialPoint(5).x} cy={dialPoint(5).y} r={DIAL_STROKE / 2} fill={c.gradeA} />
        <Circle cx={marker.x} cy={marker.y} r={MARKER_RADIUS} fill={c.surface} stroke={color} strokeWidth={5} />
      </Svg>
      <View style={styles.dialText}>
        <T num style={[styles.dialScore, { color }]}>
          {shown.toFixed(1)}
        </T>
        <T v="label" color="textMuted">
          out of 5
        </T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { minWidth: 46, borderRadius: 10, borderWidth: 1.5, overflow: 'hidden', alignItems: 'stretch' },
  pillSmall: { minWidth: 36, borderRadius: 8 },
  pillScore: { textAlign: 'center', paddingHorizontal: 8, paddingVertical: 3, fontWeight: '700' },
  pillWord: { alignItems: 'center', paddingHorizontal: 6, paddingVertical: 2 },
  dialText: { position: 'absolute', bottom: DIAL_INSET - DIAL_STROKE / 2, alignItems: 'center' },
  dialScore: { fontSize: 52, lineHeight: 56, fontWeight: '800', letterSpacing: -1.5 },
});
