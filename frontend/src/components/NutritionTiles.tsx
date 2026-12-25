import React from 'react';
import { StyleSheet, View } from 'react-native';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';
import { T } from './T';

/** The nutrient colours of the light theme. The tiles sit on a photo, so they keep one look in either theme,
 * except that dark mode keeps the green and blue it had before the light theme turned blue. */
const LIGHT_TILE_COLORS = {
  calories: '#2563EB',
  protein: '#BF6B4A',
  carbs: '#2E8C8C',
  fat: '#BF953B',
  fiber: '#6A8A5B',
};
const DARK_MODE_TILE_COLORS = { ...LIGHT_TILE_COLORS, calories: '#2D6A4E', carbs: '#4F7FA3' };

export interface TileNutrients {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Posts made before fibre was kept have none, and show no fibre tile. */
  fiberG?: number | null;
}

/** A meal's numbers as a row of small tiles along the bottom of its photo. Place it inside a positioned frame. */
export function NutritionTiles({ meal, compact }: { meal: TileNutrients; compact?: boolean }) {
  const { isDark } = useTheme();
  const TILE_COLORS = isDark ? DARK_MODE_TILE_COLORS : LIGHT_TILE_COLORS;
  const tiles = [
    { label: 'kcal', value: fmt(meal.caloriesKcal), color: TILE_COLORS.calories },
    { label: 'Protein', value: `${fmt(meal.proteinG)}g`, color: TILE_COLORS.protein },
    { label: 'Carbs', value: `${fmt(meal.carbsG)}g`, color: TILE_COLORS.carbs },
    { label: 'Fat', value: `${fmt(meal.fatG)}g`, color: TILE_COLORS.fat },
    ...(meal.fiberG != null ? [{ label: 'Fibre', value: `${fmt(meal.fiberG)}g`, color: TILE_COLORS.fiber }] : []),
  ];
  const label = `${fmt(meal.caloriesKcal)} kcal, ${fmt(meal.proteinG)} g protein, ${fmt(meal.carbsG)} g carbs, ${fmt(meal.fatG)} g fat${
    meal.fiberG != null ? `, ${fmt(meal.fiberG)} g fibre` : ''
  }`;

  return (
    <View pointerEvents="none" accessible accessibilityLabel={label} style={[styles.band, compact && styles.bandCompact]}>
      {tiles.map(tile => (
        <View key={tile.label} style={[styles.tile, compact && styles.tileCompact]}>
          <View style={[styles.bar, { backgroundColor: tile.color }]} />
          <T v={compact ? 'label' : 'strong'} num numberOfLines={1} adjustsFontSizeToFit style={styles.value}>
            {tile.value}
          </T>
          <T v="caption" numberOfLines={1} style={[styles.name, { color: tile.color }]}>
            {tile.label}
          </T>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 6,
    padding: 10,
    paddingTop: 22,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  bandCompact: { gap: 4, padding: 6, paddingTop: 14 },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  tileCompact: { paddingVertical: 4, borderRadius: 9 },
  bar: { width: 16, height: 3, borderRadius: 2, marginBottom: 4 },
  value: { color: '#1C1C1A' },
  name: { fontWeight: '600' },
});
