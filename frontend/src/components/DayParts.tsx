import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { DayDashboard, Meal, MealType } from '@/api/types';
import { clockTime } from '@/lib/dates';
import { draftStore } from '@/lib/draft';
import { MEAL_TYPES } from '@/lib/meals';
import { useMealPhoto } from '@/lib/mealPhotos';
import { fmt } from '@/lib/units';
import { type ColorName, useTheme } from '@/theme';
import { MealPhoto } from './MealPhoto';
import { Ring } from './Ring';
import { T } from './T';
import { Bar, Card } from './ui';

/** The big ring: calories left today, with eaten and goal either side. */
export function CalorieHero({ day }: { day: DayDashboard }) {
  const { c } = useTheme();
  const eaten = day.totals.caloriesKcal;
  const burned = day.exercise?.burnedKcal ?? 0;
  const goal = day.targets?.caloriesKcal ?? null;
  // Calories burned are added back to the day's budget.
  const budget = goal !== null ? goal + burned : null;
  const left = budget !== null ? budget - eaten : null;
  const over = left !== null && left < 0;

  return (
    <Card style={styles.hero}>
      <Side label="Eaten" value={fmt(eaten)} />
      <Ring progress={budget ? eaten / budget : 0} size={168} stroke={14} color={c.calories}>
        <T v="display" num color={over ? 'danger' : 'text'}>
          {left !== null ? fmt(Math.abs(left)) : fmt(eaten)}
        </T>
        <T v="small" color="textMuted">
          {left === null ? 'kcal eaten' : over ? 'kcal over' : 'kcal left'}
        </T>
        {goal !== null && (
          <T v="caption" color="textFaint" num>
            Goal {fmt(goal)}
          </T>
        )}
      </Ring>
      <Side label="Burned" value={fmt(burned)} />
    </Card>
  );
}

function Side({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <T v="h2" num>
        {value}
      </T>
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

/** Protein, carbs and fat against their targets. */
export function MacroRow({ day }: { day: DayDashboard }) {
  const macros: { label: string; key: 'proteinG' | 'carbsG' | 'fatG'; color: ColorName }[] = [
    { label: 'Protein', key: 'proteinG', color: 'protein' },
    { label: 'Carbs', key: 'carbsG', color: 'carbs' },
    { label: 'Fat', key: 'fatG', color: 'fat' },
  ];
  return (
    <Card style={{ flexDirection: 'row', gap: 18 }}>
      {macros.map(m => (
        <MacroBar key={m.key} label={m.label} value={day.totals[m.key]} target={day.targets?.[m.key] ?? null} color={m.color} />
      ))}
    </Card>
  );
}

function MacroBar({ label, value, target, color }: { label: string; value: number; target: number | null; color: ColorName }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, gap: 7 }} accessibilityLabel={`${label}: ${fmt(value)} of ${target !== null ? fmt(target) : 'no'} grams`}>
      <T v="caption" color="textMuted">
        {label}
      </T>
      <Bar value={value} max={target ?? 0} color={c[color]} />
      <T v="small" num>
        <T v="label" num>
          {fmt(value)}
        </T>
        <T v="small" color="textMuted" num>
          {target !== null ? ` / ${fmt(target)} g` : ' g'}
        </T>
      </T>
    </View>
  );
}

export function openMeal(meal: Meal) {
  draftStore.edit(meal);
  router.push('/log/review');
}

export function startLog(mealType?: MealType, logDate?: string) {
  draftStore.start({ ...(mealType && { mealType }), ...(logDate && { logDate }) });
  router.push('/log');
}

/** One meal slot (breakfast, lunch…) with everything logged in it and an add button. */
/** `budget`: the meal's share of the day's calories, shown against what it came to. */
export function MealSection({ mealType, meals, date, budget }: { mealType: MealType; meals: Meal[]; date: string; budget?: number }) {
  const { c } = useTheme();
  const meta = MEAL_TYPES.find(m => m.value === mealType)!;
  const kcal = meals.reduce((s, m) => s + m.totals.caloriesKcal, 0);

  return (
    <Card padded={false}>
      <View style={styles.sectionHead}>
        <Ionicons name={meta.icon} size={20} color={c.brand} />
        <T v="strong" style={{ flex: 1 }}>
          {meta.label}
        </T>
        {budget ? (
          <T v="label" color="textMuted" num>
            <T v="label" num color={kcal > budget * 1.1 ? 'danger' : 'text'}>
              {fmt(kcal)}
            </T>
            {` / ${fmt(budget)} kcal`}
          </T>
        ) : (
          meals.length > 0 && (
            <T v="label" color="textMuted" num>
              {fmt(kcal)} kcal
            </T>
          )
        )}
      </View>
      {/* An empty meal shows only its budget; a bar with nothing in it would just be noise. */}
      {budget && meals.length > 0 ? (
        <View style={styles.budget}>
          <Bar value={kcal} max={budget} color={c.calories} overColor={c.danger} height={4} />
        </View>
      ) : null}

      {meals.map(meal => (
        // With more than one entry in a meal, each says when it was logged, so its photo and its foods are seen together.
        <MealEntry key={meal.id} meal={meal} label={meta.label} heading={meals.length > 1} />
      ))}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add food to ${meta.label}`}
        onPress={() => startLog(mealType, date)}
        style={({ pressed }) => [styles.add, { borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
      >
        <Ionicons name="add" size={18} color={c.brand} />
        <T v="label" color="brand">
          Add food
        </T>
      </Pressable>
    </Card>
  );
}

/**
 * One logged entry of a meal, opened for editing with a tap. Its photo, when it has one, sits
 * at the top with the time it was logged and what it came to, and its foods are listed full
 * width under it: with several photos in one meal, it stays clear which foods go with which.
 */
function MealEntry({ meal, label, heading }: { meal: Meal; label: string; /** Shows the top line even without a photo. */ heading: boolean }) {
  const { c } = useTheme();
  const photo = useMealPhoto(meal.id);
  const time = clockTime(meal.loggedAt);
  const count = meal.items.length;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Edit ${label} entry from ${time}`}
      onPress={() => openMeal(meal)}
      style={({ pressed }) => [styles.entry, { borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
    >
      {(heading || !!photo) && (
        <View style={styles.entryHead}>
          {/* The photo opens full screen by itself; the rest of the entry opens the meal. */}
          <MealPhoto mealId={meal.id} size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="label">{time}</T>
            <T v="caption" color="textMuted">
              {count === 1 ? '1 food' : `${count} foods`}
            </T>
          </View>
          <T v="label" num>
            {fmt(meal.totals.caloriesKcal)} kcal
          </T>
          <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
        </View>
      )}
      {meal.items.map((item, i) => (
        <View key={item.id ?? i} style={styles.item}>
          <View style={{ flex: 1 }}>
            <T numberOfLines={1}>{item.name}</T>
            <T v="caption" color="textMuted">
              {item.quantity} {item.unit}
            </T>
          </View>
          <T v="small" color="textMuted" num>
            {fmt(item.caloriesKcal)}
          </T>
        </View>
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', paddingVertical: 24, paddingHorizontal: 8 },
  budget: { paddingHorizontal: 18, marginTop: -8, paddingBottom: 14 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 16 },
  entry: { paddingHorizontal: 18, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    minHeight: 48,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
