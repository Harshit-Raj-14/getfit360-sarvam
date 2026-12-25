import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { MealType, PlanItem } from '@/api/types';
import { tap } from './Button';
import { MEAL_TYPES } from '@/lib/meals';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';
import { CookingNote } from './CookingNote';
import { T } from './T';
import { Card, Stepper } from './ui';

interface Props {
  items: PlanItem[];
  /** When set, each meal gets an "Add food" row and each item a remove button. */
  onAdd?: (mealType: MealType) => void;
  onRemove?: (item: PlanItem) => void;
  /** When set, each item gets − / + to change how much of it is planned. */
  onQuantity?: (item: PlanItem, quantity: number) => void;
  /** When set, each item's cooking instructions can be written or changed (null takes them off). */
  onInstructions?: (item: PlanItem, instructions: string | null) => void;
  /** The plan is from the reader's dietitian: the cooking instructions are hers. */
  fromDietitian?: boolean;
}

/** One day of a meal plan, grouped by meal. Read-only unless the edit callbacks are passed. */
export function PlanMeals({ items, onAdd, onRemove, onQuantity, onInstructions, fromDietitian }: Props) {
  const { c } = useTheme();
  const editable = !!onAdd;

  return (
    <>
      {MEAL_TYPES.map(meta => {
        const mealItems = items.filter(i => i.mealType === meta.value);
        if (!editable && mealItems.length === 0) return null;
        return (
          <Card key={meta.value} padded={false}>
            <View style={styles.head}>
              <Ionicons name={meta.icon} size={20} color={c.brand} />
              <T v="strong" style={{ flex: 1 }}>
                {meta.label}
              </T>
              {mealItems.length > 0 && (
                <T v="label" color="textMuted" num>
                  {fmt(mealItems.reduce((s, i) => s + i.caloriesKcal, 0))} kcal
                </T>
              )}
            </View>
            {mealItems.map((item, i) => (
              <View key={item.id ?? i} style={[styles.item, { borderTopColor: c.border }]}>
                <View style={{ flex: 1 }}>
                  <T numberOfLines={1}>{item.name}</T>
                  <T v="caption" color="textMuted">
                    {onQuantity ? item.unit : `${item.quantity} ${item.unit}`}
                  </T>
                </View>
                {/* How to cook it is not written here: the chef's hat brings it up. */}
                <CookingNote
                  food={item.name}
                  instructions={item.cookingInstructions}
                  onChange={onInstructions ? instructions => onInstructions(item, instructions) : undefined}
                  fromDietitian={fromDietitian}
                />
                {onQuantity && <Stepper value={item.quantity} onChange={quantity => onQuantity(item, quantity)} />}
                <T v="small" color="textMuted" num style={onQuantity && styles.kcal}>
                  {fmt(item.caloriesKcal)}
                </T>
                {onRemove && (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`} hitSlop={10} onPress={() => onRemove(item)}>
                    <Ionicons name="close" size={20} color={c.textFaint} />
                  </Pressable>
                )}
              </View>
            ))}
            {onAdd && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add food to ${meta.label}`}
                onPress={() => onAdd(meta.value)}
                style={({ pressed }) => [styles.add, { borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
              >
                <Ionicons name="add" size={18} color={c.brand} />
                <T v="label" color="brand">
                  Add food
                </T>
              </Pressable>
            )}
          </Card>
        );
      })}
    </>
  );
}

/** Day picker for a plan longer than one day; scrolls sideways when the days do not fit. */
export function DayTabs({ days, value, onChange }: { days: number; value: number; onChange: (dayIndex: number) => void }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.dayScroll} contentContainerStyle={styles.days}>
      {Array.from({ length: days }, (_, i) => i + 1).map(day => {
        const active = day === value;
        return (
          <Pressable
            key={day}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => {
              tap();
              onChange(day);
            }}
            style={[styles.day, { backgroundColor: active ? c.text : c.surface }]}
          >
            <T v="label" color={active ? 'bg' : 'textMuted'}>
              Day {day}
            </T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Lets the day row scroll edge to edge past the screen padding.
  dayScroll: { marginHorizontal: -20, flexGrow: 0 },
  days: { gap: 8, paddingHorizontal: 20 },
  day: { paddingHorizontal: 16, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 16 },
  // Keeps the calorie column steady while the stepper changes the number.
  kcal: { minWidth: 34, textAlign: 'right' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    minHeight: 48,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
