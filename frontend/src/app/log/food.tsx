import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Food } from '@/api/types';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, ErrorState, Field, InlineError, Loading, ToggleRow } from '@/components/ui';
import { useCreateFood, useDeleteFood, useFood, useUpdateFood } from '@/hooks/queries';
import { confirm } from '@/lib/confirm';
import { toast } from '@/lib/toast';
import { fmt, parseNumber } from '@/lib/units';
import { useTheme } from '@/theme';
import { goBack } from '@/lib/nav';

/** Create a custom food that then shows up in search, or edit one when an id is passed. */
export default function FoodScreen() {
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const food = useFood(id);

  if (id && !food.data) {
    return (
      <Screen nav="back" title="Edit food">
        {food.isError ? <ErrorState error={food.error} onRetry={() => food.refetch()} /> : <Loading shape="form" />}
      </Screen>
    );
  }
  return <FoodForm food={id ? food.data : undefined} startName={name} />;
}

const text = (n: number | null | undefined) => (n != null ? String(n) : '');

function FoodForm({ food, startName }: { food?: Food; startName?: string }) {
  const { c } = useTheme();
  const create = useCreateFood();
  const update = useUpdateFood();
  const remove = useDeleteFood();
  const [name, setName] = useState(food?.name ?? startName ?? '');
  const [unit, setUnit] = useState(food?.servingUnit ?? 'serving');
  const [grams, setGrams] = useState(text(food?.servingGrams));
  const [calories, setCalories] = useState(text(food?.caloriesKcal));
  const [protein, setProtein] = useState(text(food?.proteinG));
  const [carbs, setCarbs] = useState(text(food?.carbsG));
  const [fat, setFat] = useState(text(food?.fatG));
  const [sugar, setSugar] = useState(text(food?.sugarG));
  const [fiber, setFiber] = useState(text(food?.fiberG));
  const [sodium, setSodium] = useState(text(food?.sodiumMg));
  const [saturated, setSaturated] = useState(text(food?.saturatedFatG));
  const [isBeverage, setIsBeverage] = useState(food?.isBeverage ?? false);

  const kcal = parseNumber(calories);
  const optional = [grams, protein, carbs, fat].map(v => (v.trim() === '' ? 0 : parseNumber(v)));
  // Left blank means not known, which is saved as no value.
  const extra = (value: string) => (value.trim() === '' ? null : parseNumber(value));
  const extrasValid = [sugar, fiber, sodium, saturated].every(t => t.trim() === '' || (parseNumber(t) ?? -1) >= 0);
  const filled =
    name.trim().length > 1 &&
    unit.trim().length > 0 &&
    kcal !== null &&
    kcal >= 0 &&
    optional.every(n => n !== null && n >= 0) &&
    extrasValid;
  // Numbers that cannot all be true, mostly typing mistakes. The server checks the same things.
  const problem = filled ? whatIsWrong() : null;
  const valid = filled && problem === null;

  function whatIsWrong(): string | null {
    const [weight, p, c2, f] = optional as number[];
    const hasWeight = grams.trim() !== '';
    const [sugarG, fiberG, saturatedG] = [extra(sugar), extra(fiber), extra(saturated)];
    if (hasWeight && p + c2 + f > weight + 1) {
      return `Protein, carbs and fat add up to ${fmt(p + c2 + f)} g, more than the ${fmt(weight)} g the serving weighs.`;
    }
    if (hasWeight && kcal! > weight * 9 + 5) return `${fmt(weight)} g of any food has at most ${fmt(weight * 9)} kcal.`;
    if (sugarG !== null && sugarG > c2 + 0.5) return 'Sugar is part of the carbs, so it cannot be more than the carbs.';
    if (fiberG !== null && fiberG > c2 + 0.5) return 'Fibre is part of the carbs, so it cannot be more than the carbs.';
    if (saturatedG !== null && saturatedG > f + 0.5) return 'Saturated fat is part of the fat, so it cannot be more than the fat.';
    if (4 * (p + c2) + 9 * f > kcal! * 2 + 50) {
      return `That much protein, carbs and fat is about ${fmt(4 * (p + c2) + 9 * f)} kcal. Check the calories or the grams.`;
    }
    return null;
  }

  async function save() {
    const input = {
      name: name.trim(),
      brand: food?.brand ?? null,
      servingQty: food?.servingQty ?? 1,
      servingUnit: unit.trim(),
      servingGrams: grams.trim() === '' ? null : optional[0],
      caloriesKcal: kcal!,
      proteinG: optional[1]!,
      carbsG: optional[2]!,
      fatG: optional[3]!,
      sugarG: extra(sugar),
      fiberG: extra(fiber),
      sodiumMg: extra(sodium),
      saturatedFatG: extra(saturated),
      isBeverage,
    };
    try {
      if (food) await update.mutateAsync({ id: food.id, input });
      else await create.mutateAsync(input);
      toast('Food saved');
      goBack();
    } catch {
      // Shown below from the mutation state.
    }
  }

  async function onDelete() {
    if (!(await confirm('Delete this food?', 'Meals you already logged with it stay as they are.', 'Delete'))) return;
    remove.mutate(food!.id, { onSuccess: () => goBack() });
  }

  return (
    <Screen
      nav="back"
      title={food ? 'Edit food' : 'New food'}
      right={
        food ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Delete food" hitSlop={12} onPress={onDelete}>
            <Ionicons name="trash-outline" size={21} color={c.danger} />
          </Pressable>
        ) : undefined
      }
      footer={
        <Button
          title={food ? 'Save changes' : 'Save food'}
          onPress={save}
          loading={create.isPending || update.isPending}
          disabled={!valid}
        />
      }
    >
      <T color="textMuted">
        {food
          ? 'Changes apply to meals you log from now on. Meals already in your diary keep their numbers.'
          : "Enter the values for one serving. You'll find it in search afterwards."}
      </T>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Mum's rajma" autoFocus={!food && !startName} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1.4 }}>
          <Field label="One serving is a" value={unit} onChangeText={setUnit} autoCapitalize="none" placeholder="bowl" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Weight (optional)" value={grams} onChangeText={setGrams} keyboardType="decimal-pad" suffix="g" />
        </View>
      </View>
      <Field label="Calories" value={calories} onChangeText={setCalories} keyboardType="decimal-pad" suffix="kcal" />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Protein" value={protein} onChangeText={setProtein} keyboardType="decimal-pad" suffix="g" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Carbs" value={carbs} onChangeText={setCarbs} keyboardType="decimal-pad" suffix="g" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Fat" value={fat} onChangeText={setFat} keyboardType="decimal-pad" suffix="g" />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Sugar (optional)" value={sugar} onChangeText={setSugar} keyboardType="decimal-pad" suffix="g" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Fibre (optional)" value={fiber} onChangeText={setFiber} keyboardType="decimal-pad" suffix="g" />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Sodium (optional)" value={sodium} onChangeText={setSodium} keyboardType="decimal-pad" suffix="mg" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Saturated fat (optional)" value={saturated} onChangeText={setSaturated} keyboardType="decimal-pad" suffix="g" />
        </View>
      </View>
      <Card style={{ paddingVertical: 4 }}>
        <ToggleRow title="This is a drink" hint="Drinks are rated on a stricter scale." value={isBeverage} onChange={setIsBeverage} last />
      </Card>
      <T v="caption" color="textMuted">
        With the weight, saturated fat, sugar and sodium filled in, this food gets a health rating.
      </T>
      <InlineError error={problem ?? create.error ?? update.error ?? remove.error} />
    </Screen>
  );
}
