import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { Food } from '@/api/types';
import { foodLabel } from '@/lib/nutrition';
import { CATEGORIES } from '@/lib/ratingView';
import { fmt } from '@/lib/units';
import { radius, useTheme } from '@/theme';
import { ScorePill } from './Score';
import { T } from './T';

/**
 * One food in the ratings catalogue: its photo with the score on the corner, then name, brand
 * and calories. Opens the food's rating page. Fills the width its row gives it.
 */
export const FoodCard = React.memo(function FoodCard({ food }: { food: Food }) {
  const { c } = useTheme();
  const shelf = food.category ? CATEGORIES[food.category] : null;
  const rating = food.rating ?? null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rating ? `${foodLabel(food)}, rated ${rating.score.toFixed(1)} out of 5` : foodLabel(food)}
      onPress={() => router.push({ pathname: '/ratings/[id]', params: { id: food.id } })}
      style={({ pressed }) => [styles.card, { backgroundColor: c.surface }, pressed && styles.pressed]}
    >
      {food.imageUrl ? (
        // Packs are shot on white, so the photo sits on white in both themes and is never cropped.
        <View style={[styles.photo, styles.photoWhite]}>
          <Image source={{ uri: food.imageUrl }} style={styles.image} resizeMode="contain" />
        </View>
      ) : (
        <View style={[styles.photo, { backgroundColor: shelf ? c[shelf.tint] : c.brandSoft }]}>
          {shelf ? (
            <T style={styles.emoji}>{shelf.emoji}</T>
          ) : (
            <Ionicons name={food.isBeverage ? 'cafe-outline' : 'restaurant-outline'} size={40} color={c.brand} />
          )}
        </View>
      )}
      {rating && (
        <View style={styles.badge}>
          <ScorePill rating={rating} small />
        </View>
      )}

      <View style={styles.text}>
        <T v="small" numberOfLines={2} style={styles.name}>
          {food.name}
        </T>
        <T v="caption" color="textMuted" numberOfLines={1}>
          {food.brand || (shelf ? shelf.label : 'Everyday food')}
        </T>
        <T v="caption" color="textMuted" numberOfLines={1} style={styles.energy}>
          <T v="label" num>
            {fmt(food.caloriesKcal)}
          </T>
          {` kcal · ${food.servingQty} ${food.servingUnit}`}
        </T>
      </View>
    </Pressable>
  );
});

const PAD = 8;

const styles = StyleSheet.create({
  // minWidth lets long names shrink on the web instead of pushing the card wider than its half.
  card: { flex: 1, minWidth: 0, padding: PAD, borderRadius: radius.md, gap: 8 },
  pressed: { opacity: 0.7 },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photoWhite: { backgroundColor: '#FFFFFF', padding: 8 },
  image: { width: '100%', height: '100%' },
  emoji: { fontSize: 52, lineHeight: 64 },
  badge: { position: 'absolute', top: PAD + 6, left: PAD + 6 },
  text: { flex: 1, gap: 2, paddingHorizontal: 2, paddingBottom: 2 },
  // Always two lines tall, so the brand and calories line up across a row.
  name: { fontWeight: '600', minHeight: 40 },
  energy: { marginTop: 'auto', paddingTop: 4 },
});
