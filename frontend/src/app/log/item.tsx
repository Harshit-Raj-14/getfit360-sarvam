import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Field } from '@/components/ui';
import { draftStore, useDraft } from '@/lib/draft';
import { parseNumber } from '@/lib/units';
import { goBack } from '@/lib/nav';

/** Correct one food in the meal draft: its name, amount and nutrients. */
export default function EditItem() {
  const { index } = useLocalSearchParams<{ index: string }>();
  const i = Number(index);
  const item = useDraft().items[i];

  const [name, setName] = useState(item?.name ?? '');
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1));
  const [unit, setUnit] = useState(item?.unit ?? 'serving');
  const [calories, setCalories] = useState(String(item?.caloriesKcal ?? 0));
  const [protein, setProtein] = useState(String(item?.proteinG ?? 0));
  const [carbs, setCarbs] = useState(String(item?.carbsG ?? 0));
  const [fat, setFat] = useState(String(item?.fatG ?? 0));

  const [sugar, setSugar] = useState(item?.sugarG != null ? String(item.sugarG) : '');
  const [fiber, setFiber] = useState(item?.fiberG != null ? String(item.fiberG) : '');
  const [sodium, setSodium] = useState(item?.sodiumMg != null ? String(item.sodiumMg) : '');

  const numbers = [quantity, calories, protein, carbs, fat].map(parseNumber);
  // Left blank means not known, which is saved as no value.
  const extra = (text: string) => (text.trim() === '' ? null : parseNumber(text));
  const extrasValid = [sugar, fiber, sodium].every(t => t.trim() === '' || (parseNumber(t) ?? -1) >= 0);
  const valid =
    name.trim().length > 0 &&
    unit.trim().length > 0 &&
    numbers.every(n => n !== null && n >= 0) &&
    numbers[0]! > 0 &&
    extrasValid;

  function save() {
    if (!item) return;
    draftStore.setItem(i, {
      ...item,
      name: name.trim(),
      quantity: numbers[0]!,
      unit: unit.trim(),
      caloriesKcal: numbers[1]!,
      proteinG: numbers[2]!,
      carbsG: numbers[3]!,
      fatG: numbers[4]!,
      sugarG: extra(sugar),
      fiberG: extra(fiber),
      sodiumMg: extra(sodium),
      // Corrected by hand, so no longer an uncertain estimate.
      confidence: null,
    });
    goBack();
  }

  return (
    <Screen nav="back" title="Edit food" footer={<Button title="Done" onPress={save} disabled={!valid} />}>
      <Field label="Name" value={name} onChangeText={setName} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Amount" value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1.4 }}>
          <Field label="Unit" value={unit} onChangeText={setUnit} autoCapitalize="none" />
        </View>
      </View>
      <Field label="Calories, for this amount" value={calories} onChangeText={setCalories} keyboardType="decimal-pad" suffix="kcal" />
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
          <Field label="Sugar" value={sugar} onChangeText={setSugar} keyboardType="decimal-pad" suffix="g" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Fibre" value={fiber} onChangeText={setFiber} keyboardType="decimal-pad" suffix="g" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Sodium" value={sodium} onChangeText={setSodium} keyboardType="decimal-pad" suffix="mg" />
        </View>
      </View>
    </Screen>
  );
}
