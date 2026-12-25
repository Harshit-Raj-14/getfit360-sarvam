import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, tap } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty } from '@/components/ui';
import { draftStore, useDraft } from '@/lib/draft';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';

/** After a photo of a menu: the dishes found on it, for the user to tick what they had. */
export default function PickFromMenu() {
  const { c } = useTheme();
  const { choices } = useDraft();
  const [picked, setPicked] = useState<number[]>([]);

  const toggle = (index: number) =>
    setPicked(prev => (prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index]));

  function next() {
    draftStore.patch({ items: picked.sort((a, b) => a - b).map(i => choices[i]), choices: [] });
    router.replace('/log/review');
  }

  const kcal = picked.reduce((sum, i) => sum + choices[i].caloriesKcal, 0);

  return (
    <Screen
      nav="close"
      title="What did you have?"
      footer={
        <Button
          title={picked.length ? `Add ${picked.length} ${picked.length === 1 ? 'dish' : 'dishes'} · ${fmt(kcal)} kcal` : 'Pick what you had'}
          onPress={next}
          disabled={picked.length === 0}
        />
      }
    >
      <T color="textMuted">
        That looks like a menu. Tick the dishes you had; you can change the amounts on the next screen. The numbers are
        estimates for one typical serving.
      </T>

      {choices.length === 0 ? (
        <Card>
          <Empty icon="restaurant-outline" title="No dishes to pick from" hint="Go back and take the photo again." />
        </Card>
      ) : (
        <Card padded={false}>
          {choices.map((dish, i) => {
            const selected = picked.includes(i);
            return (
              <Pressable
                key={i}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  tap();
                  toggle(i);
                }}
                style={({ pressed }) => [
                  styles.row,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                  pressed && { opacity: 0.6 },
                ]}
              >
                <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={22} color={selected ? c.brand : c.textFaint} />
                <View style={{ flex: 1 }}>
                  <T numberOfLines={2}>{dish.name}</T>
                  <T v="caption" color="textMuted" num>
                    {dish.quantity} {dish.unit} · {fmt(dish.proteinG)} g protein
                  </T>
                </View>
                <T v="small" color="textMuted" num>
                  {fmt(dish.caloriesKcal)} kcal
                </T>
              </Pressable>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 60 },
});
