import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { Food } from '@/api/types';
import { foodLabel } from '@/lib/nutrition';
import { CATEGORIES, GRADE_COLOR, PROCESSING, TONE_COLOR, VERDICTS } from '@/lib/ratingView';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';
import { AddFoodPhoto } from './AddFoodPhoto';
import { DietMark } from './DietMark';
import { T } from './T';

/**
 * One food in the ratings list: a small photo, the name and brand, the calories, and the score
 * at the end of the row where the eye lands. Opens the food's rating page. A food with no
 * photo shows its shelf's picture and a plus to send one in.
 */
export const FoodRow = React.memo(function FoodRow({ food, first }: { food: Food; first?: boolean }) {
  const { c } = useTheme();
  const shelf = food.category ? CATEGORIES[food.category] : null;
  const rating = food.rating ?? null;
  const processing = food.novaGroup ? PROCESSING[food.novaGroup] : undefined;
  const typical = food.typicalServing ?? null;
  const perGram = food.servingGrams ? food.caloriesKcal / food.servingGrams : null;
  // What one helping costs, when we know how big a helping is; otherwise what the stored serving does.
  const energy =
    typical && perGram !== null
      ? `${fmt(perGram * typical.amount)} kcal · ${typical.label}`
      : `${fmt(food.caloriesKcal)} kcal · ${food.servingQty} ${food.servingUnit}`;

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          (rating
            ? `${foodLabel(food)}, rated ${rating.approximate ? 'about ' : ''}${rating.score.toFixed(1)} out of 5, ${VERDICTS[rating.grade].word}`
            : foodLabel(food)) + (processing ? `, ${processing.value.toLowerCase()}` : '')
        }
        onPress={() => router.push({ pathname: '/ratings/[id]', params: { id: food.id } })}
        style={({ pressed }) => [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, pressed && styles.pressed]}
      >
        {food.imageUrl ? (
          // Packs are shot on white, so the photo sits on white in both themes and is never cropped.
          <View style={[styles.photo, styles.photoWhite]}>
            <Image source={{ uri: food.imageUrl }} style={styles.image} resizeMode="contain" />
          </View>
        ) : (
          <View style={[styles.photo, { backgroundColor: shelf ? c[shelf.tint] : c.brandSoft }]}>
            {shelf ? <T style={styles.emoji}>{shelf.emoji}</T> : <Ionicons name={food.isBeverage ? 'cafe-outline' : 'restaurant-outline'} size={24} color={c.brand} />}
          </View>
        )}

        <View style={styles.text}>
          <View style={styles.nameRow}>
            {/* The pack's green or brown mark, as food apps in India show it, when it is on record. */}
            {food.dietType && (
              <View style={styles.mark}>
                <DietMark type={food.dietType} size={12} />
              </View>
            )}
            <T v="small" numberOfLines={2} style={[styles.name, { flex: 1 }]}>
              {food.name}
            </T>
          </View>
          <T v="caption" color="textMuted" numberOfLines={1}>
            {food.brand || (shelf ? shelf.label : 'Everyday food')}
          </T>
          <T v="caption" color="textFaint" numberOfLines={1} num>
            {energy}
            {processing && <T v="caption" style={{ color: c[TONE_COLOR[processing.tone]] }}>{` · ${processing.value}`}</T>}
          </T>
        </View>

        {rating && (
          <View style={styles.score}>
            <View style={[styles.scoreBox, { backgroundColor: c[GRADE_COLOR[rating.grade]] }]}>
              <T v="strong" num style={{ color: c.onGrade }}>
                {/* ≈: not a packaged product, so the rating is a rough guide. */}
                {rating.approximate ? '≈' : ''}
                {rating.score.toFixed(1)}
              </T>
            </View>
            <T v="caption" style={{ color: c[GRADE_COLOR[rating.grade]] }} numberOfLines={1}>
              {VERDICTS[rating.grade].word}
            </T>
          </View>
        )}
      </Pressable>

      {/* The plus to send in a photo is a button of its own, so it sits over the row rather than
          inside it: on the web a button inside a button is not allowed. This lays it over the
          corner of the photo, which the row centres top to bottom. */}
      {!food.imageUrl && food.source === 'system' && (
        <View pointerEvents="box-none" style={styles.overPhoto}>
          <View pointerEvents="box-none" style={styles.photoFrame}>
            <View style={styles.plus}>
              <AddFoodPhoto food={food} compact />
            </View>
          </View>
        </View>
      )}
    </View>
  );
});

const PHOTO = 60;
const ROW_INSET = 14;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: ROW_INSET, paddingVertical: 12 },
  // Where the photo is in the row: in from the left by the row's padding, centred top to bottom.
  overPhoto: { position: 'absolute', top: 0, bottom: 0, left: ROW_INSET, width: PHOTO, justifyContent: 'center' },
  photoFrame: { width: PHOTO, height: PHOTO },
  pressed: { opacity: 0.65 },
  photo: { width: PHOTO, height: PHOTO, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photoWhite: { backgroundColor: '#FFFFFF', padding: 4 },
  image: { width: '100%', height: '100%' },
  nameRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  // Lines the mark up with the first line of the name.
  mark: { paddingTop: 3 },
  emoji: { fontSize: 28, lineHeight: 36 },
  plus: { position: 'absolute', right: -6, bottom: -6 },
  // minWidth lets a long name shrink on the web instead of pushing the score off the row.
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontWeight: '600' },
  score: { width: 64, alignItems: 'center', gap: 3 },
  scoreBox: { minWidth: 46, height: 30, borderRadius: 10, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
});
