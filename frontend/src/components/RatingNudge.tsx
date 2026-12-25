import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFood } from '@/hooks/queries';
import { foodLabel } from '@/lib/nutrition';
import { GRADE_SOFT, VERDICTS } from '@/lib/ratingView';
import { radius, useTheme } from '@/theme';
import { tap } from './Button';
import { ScorePill } from './Score';
import { T } from './T';

/**
 * Shown next to a meal being put together: how a food in it is rated, and the way to its
 * rating page. Packaged products always get one; other foods only when they are rated Poor
 * or Very poor, where the page also offers better picks. Nothing is shown for a food that
 * is not rated or cannot be loaded.
 */
export function RatingNudge({ foodId }: { foodId: string }) {
  const { c } = useTheme();
  const food = useFood(foodId).data;
  const rating = food?.rating;
  if (!food || !rating) return null;
  const poor = rating.grade === 'D' || rating.grade === 'E';
  if (!poor && !food.barcode) return null;
  const verdict = VERDICTS[rating.grade];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${foodLabel(food)} is rated ${rating.score.toFixed(1)} out of 5, ${verdict.word}. See why`}
      onPress={() => {
        tap();
        router.push({ pathname: '/ratings/[id]', params: { id: food.id, picking: '1' } });
      }}
      style={({ pressed }) => [styles.card, { backgroundColor: c[GRADE_SOFT[rating.grade]], opacity: pressed ? 0.75 : 1 }]}
    >
      <T style={styles.emoji}>{verdict.emoji}</T>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="strong" numberOfLines={1}>
          {foodLabel(food)}
        </T>
        <T v="small" color="textMuted">
          {poor ? 'Rated low. See why, and better picks to swap it for.' : `${verdict.line} See what is behind the score.`}
        </T>
      </View>
      <ScorePill rating={rating} word />
      <Ionicons name="chevron-forward" size={16} color={c.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.md },
  emoji: { fontSize: 26, lineHeight: 32 },
});
