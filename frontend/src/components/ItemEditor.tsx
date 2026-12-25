import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { MealItem } from '@/api/types';
import { scaleItem } from '@/lib/nutrition';
import { parseNumber } from '@/lib/units';
import { useTheme } from '@/theme';
import { T } from './T';
import { Field } from './ui';

type Nutrient = 'caloriesKcal' | 'proteinG' | 'carbsG' | 'fatG' | 'fiberG';

const NUTRIENTS: { key: Nutrient; label: string; suffix: string }[] = [
  { key: 'caloriesKcal', label: 'Calories', suffix: 'kcal' },
  { key: 'proteinG', label: 'Protein', suffix: 'g' },
  { key: 'carbsG', label: 'Carbs', suffix: 'g' },
  { key: 'fatG', label: 'Fat', suffix: 'g' },
  { key: 'fiberG', label: 'Fibre', suffix: 'g' },
];

const numbersOf = (item: MealItem): Record<Nutrient, string> => ({
  caloriesKcal: String(item.caloriesKcal),
  proteinG: String(item.proteinG),
  carbsG: String(item.carbsG),
  fatG: String(item.fatG),
  // Not known for every food: an empty box, counted as none.
  fiberG: item.fiberG != null ? String(item.fiberG) : '',
});

/**
 * One food of a meal, open for correcting where it stands in the list: its name, how much
 * of it, and its numbers. Changing the amount scales the numbers with it; changing a number
 * changes only that number. Every valid change is kept at once, so there is nothing to save.
 */
export function ItemEditor({ item, onChange, onRemove }: { item: MealItem; onChange: (item: MealItem) => void; onRemove: () => void }) {
  const { c } = useTheme();
  // What is typed is held here, so a half-typed number ("12.") is not rewritten under the user's fingers.
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [unit, setUnit] = useState(item.unit);
  const [numbers, setNumbers] = useState(() => numbersOf(item));

  // Corrected by hand, so no longer an uncertain estimate.
  const keep = (changes: Partial<MealItem>) => onChange({ ...item, ...changes, confidence: null });

  function changeQuantity(text: string) {
    setQuantity(text);
    const q = parseNumber(text);
    if (q === null || q <= 0) return;
    const scaled = scaleItem(item, q);
    setNumbers(numbersOf(scaled));
    onChange({ ...scaled, confidence: null });
  }

  function changeNumber(key: Nutrient, text: string) {
    setNumbers({ ...numbers, [key]: text });
    const n = parseNumber(text);
    if (n !== null && n >= 0) keep({ [key]: n });
    else if (key === 'fiberG' && text.trim() === '') keep({ fiberG: null });
  }

  const quantityOk = (parseNumber(quantity) ?? 0) > 0;

  return (
    <View style={styles.editor}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Field
            value={name}
            onChangeText={text => {
              setName(text);
              if (text.trim()) keep({ name: text.trim() });
            }}
            accessibilityLabel="Food name"
            placeholder="Food name"
            error={name.trim() ? null : 'Give it a name'}
          />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`} hitSlop={10} onPress={onRemove} style={styles.remove}>
          <Ionicons name="trash-outline" size={20} color={c.danger} />
        </Pressable>
      </View>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Field label="Amount" value={quantity} onChangeText={changeQuantity} keyboardType="decimal-pad" error={quantityOk ? null : 'More than 0'} />
        </View>
        <View style={{ flex: 1.4 }}>
          <Field
            label="Unit"
            value={unit}
            onChangeText={text => {
              setUnit(text);
              if (text.trim()) keep({ unit: text.trim() });
            }}
            autoCapitalize="none"
          />
        </View>
      </View>
      <View style={styles.grid}>
        {NUTRIENTS.map(n => (
          <View key={n.key} style={styles.cell}>
            <Field label={n.label} value={numbers[n.key]} onChangeText={text => changeNumber(n.key, text)} keyboardType="decimal-pad" suffix={n.suffix} />
          </View>
        ))}
      </View>
      <T v="caption" color="textFaint">
        The numbers are for this amount. Change the amount and they follow.
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  remove: { height: 54, width: 34, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  // Two to a line, so each number has room for its unit.
  cell: { flexBasis: '45%', flexGrow: 1 },
});
