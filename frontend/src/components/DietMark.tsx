import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { IdeaDiet } from '@/api/types';
import { useTheme } from '@/theme';

/**
 * The mark printed on Indian food packs: a green square with a dot for vegetarian food, a
 * brown square with a triangle for non-vegetarian food and food with egg.
 */
export function DietMark({ type, size = 16 }: { type: IdeaDiet; size?: number }) {
  const { c } = useTheme();
  const veg = type === 'veg' || type === 'vegan';
  const color = veg ? c.vegMark : c.nonVegMark;
  const inner = size * 0.5;
  return (
    <View
      accessibilityLabel={veg ? 'Vegetarian mark' : 'Non-vegetarian mark'}
      style={[styles.box, { width: size, height: size, borderColor: color, borderWidth: Math.max(1.5, size / 10), borderRadius: size / 8 }]}
    >
      {veg ? (
        <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: color }} />
      ) : (
        // A triangle drawn with borders: the bottom border is the triangle, the side ones are clear.
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: inner / 1.7,
            borderRightWidth: inner / 1.7,
            borderBottomWidth: inner,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderBottomColor: color,
            marginTop: -inner / 8,
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
});
