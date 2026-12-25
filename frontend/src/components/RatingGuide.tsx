import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { NutriGrade } from '@/api/types';
import { GRADE_COLOR, VERDICTS } from '@/lib/ratingView';
import { radius, useTheme } from '@/theme';
import { Sheet } from './Sheet';
import { T } from './T';

const STEPS: { emoji: string; title: string; text: string }[] = [
  {
    emoji: '🔬',
    title: 'What is in 100 g',
    text: 'Sugar, salt, saturated fat and energy count against a food. Fibre, protein and fruit, vegetables and pulses count for it. These are the Nutri-Score rules, the front-of-pack label used in several European countries.',
  },
  {
    emoji: '🏷️',
    title: 'The published grade comes first',
    text: 'For a packaged product we show the grade Open Food Facts has published. Where there is none, and for home foods, we work it out from the nutrients with the same rules.',
  },
  {
    emoji: '≈',
    title: 'Dishes are approximate',
    text: 'Nutri-Score is made for packaged foods. A home-cooked or restaurant dish is rated from typical values, so its score is marked ≈: the recipe, the oil and the portion can change it, and the water in cooked food makes it look better per 100 g than it is.',
  },
  {
    emoji: '🎯',
    title: 'A score out of 5',
    text: 'The grade, A to E, sets the range. How far a food is from the next grade fills in the decimals, so two products with the same grade can still be told apart.',
  },
  {
    emoji: '🏭',
    title: 'Processing and additives',
    text: 'How processed a food is (unprocessed, cooking ingredient, processed or ultra-processed) is shown next to its score, and its additives when the ingredients are on record. They help you judge a food, but they do not change its score: Nutri-Score looks at nutrients, not processing, so the two are read side by side.',
  },
];

const SCALE: [NutriGrade, string][] = [
  ['A', '4.5 to 5'],
  ['B', '3.5 to 4.4'],
  ['C', '2.5 to 3.4'],
  ['D', '1.5 to 2.4'],
  ['E', 'Under 1.5'],
];

/** "How does the rating work?", as a sheet over the ratings screens. */
export function RatingGuide({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { c } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title="How the rating works">
      <T color="textMuted">Every food gets a score out of 5 for how healthy it is, from what is on its label. Higher is better.</T>

      {STEPS.map((step, i) => (
        <View key={step.title} style={styles.step}>
          <T style={styles.emoji}>{step.emoji}</T>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="strong">
              {i + 1}. {step.title}
            </T>
            <T v="small" color="textMuted">
              {step.text}
            </T>
          </View>
        </View>
      ))}

      <View style={[styles.scale, { backgroundColor: c.surfaceAlt }]}>
        {SCALE.map(([grade, range]) => (
          <View key={grade} style={styles.scaleRow}>
            <View style={[styles.dot, { backgroundColor: c[GRADE_COLOR[grade]] }]} />
            <T v="label" style={{ flex: 1 }}>
              {VERDICTS[grade].emoji} {VERDICTS[grade].word}
            </T>
            <T v="small" color="textMuted" num>
              {range}
            </T>
          </View>
        ))}
      </View>

      <T v="caption" color="textFaint">
        Ratings come from product labels and public sources, which can change or differ by region, so check the pack
        for anything that matters to you. Words such as Poor describe the rating, not the product. A guide, not medical
        advice.
      </T>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 12 },
  emoji: { fontSize: 26, lineHeight: 32 },
  scale: { borderRadius: radius.md, padding: 14, gap: 10 },
  scaleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 6 },
});
