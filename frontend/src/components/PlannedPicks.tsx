import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { PlanItem, PlanToday } from '@/api/types';
import { mealLabel } from '@/lib/meals';
import { fmt } from '@/lib/units';
import { radius, space, useTheme } from '@/theme';
import { Button, tap } from './Button';
import { CookingNote } from './CookingNote';
import { T } from './T';

interface Props {
  plan: NonNullable<PlanToday['plan']>;
  meal: PlanToday['meals'][number];
  /** Logs the whole planned meal as it is. Left out where only single foods are picked. */
  onLogAll?: () => void;
  logging?: boolean;
  /** When set, each food has a "+" that adds just that food to the meal being logged. */
  onAdd?: (item: PlanItem) => void;
  disabled?: boolean;
}

/**
 * What the user's plan says to eat for one meal, offered where a meal is logged. A plan made
 * by their dietitian is shown as her recommendation. Each food can be added on its own, or
 * the whole meal logged in one tap; a chef's hat on a food opens how she wants it cooked.
 */
export function PlannedPicks({ plan, meal, onLogAll, logging, onAdd, disabled }: Props) {
  const { c } = useTheme();
  const kcal = meal.items.reduce((s, i) => s + i.caloriesKcal, 0);

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: plan.fromDietitian ? c.brand : c.border }]}>
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: c.brandSoft }]}>
          <Ionicons name={plan.fromDietitian ? 'medkit' : 'calendar'} size={15} color={c.brand} />
        </View>
        <View style={{ flex: 1 }}>
          <T v="strong" color="brand">
            {plan.fromDietitian ? 'Recommended by your dietitian' : 'From your plan'}
          </T>
          <T v="caption" color="textMuted" numberOfLines={1} num>
            {mealLabel(meal.mealType)} · {plan.name} · {fmt(kcal)} kcal
          </T>
        </View>
        {meal.logged && (
          <View style={[styles.logged, { backgroundColor: c.brandSoft }]}>
            <Ionicons name="checkmark" size={13} color={c.brand} />
            <T v="caption" color="brand">
              Logged
            </T>
          </View>
        )}
      </View>

      <View>
        {meal.items.map((item, i) => (
          <View key={item.id ?? i} style={[styles.item, { borderTopColor: c.border }]}>
            <View style={{ flex: 1 }}>
              <T numberOfLines={1}>{item.name}</T>
              <T v="caption" color="textMuted" num>
                {item.quantity} {item.unit} · {fmt(item.caloriesKcal)} kcal
              </T>
            </View>
            <CookingNote food={item.name} instructions={item.cookingInstructions} fromDietitian={plan.fromDietitian} />
            {onAdd && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add ${item.name}`}
                hitSlop={8}
                disabled={disabled}
                onPress={() => {
                  tap();
                  onAdd(item);
                }}
                style={({ pressed }) => (pressed || disabled ? { opacity: 0.5 } : null)}
              >
                <Ionicons name="add-circle" size={28} color={c.brand} />
              </Pressable>
            )}
          </View>
        ))}
      </View>

      {onLogAll && !meal.logged && (
        <Button
          title={meal.items.length === 1 ? `Log it · ${fmt(kcal)} kcal` : `Log all ${meal.items.length} · ${fmt(kcal)} kcal`}
          small
          icon="checkmark"
          loading={logging}
          disabled={disabled}
          onPress={onLogAll}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10, padding: space.lg + 2, borderRadius: radius.lg, borderWidth: 1.5 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  logged: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 24, paddingHorizontal: 9, borderRadius: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth },
});
