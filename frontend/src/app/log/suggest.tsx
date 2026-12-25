import { router } from 'expo-router';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import type { MealSuggestion } from '@/api/types';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Loading, Segmented } from '@/components/ui';
import { useRecommendations } from '@/hooks/queries';
import { draftStore, useDraft } from '@/lib/draft';
import { MEAL_TYPES, mealLabel } from '@/lib/meals';
import { sumNutrients } from '@/lib/nutrition';
import { fmt } from '@/lib/units';

/** AI meal ideas for the chosen meal, each one loggable through the usual review screen. */
export default function Suggest() {
  const draft = useDraft();
  const recommend = useRecommendations();
  const { mutate } = recommend;

  useEffect(() => {
    mutate({ mealType: draft.mealType, count: 3 });
  }, [mutate, draft.mealType]);

  function use(suggestion: MealSuggestion) {
    draftStore.patch({
      inputMethod: 'manual',
      aiAnalysisId: recommend.data?.analysisId ?? null,
      items: suggestion.items,
    });
    router.replace('/log/review');
  }

  return (
    <Screen nav="back" title={`Ideas for ${mealLabel(draft.mealType).toLowerCase()}`}>
      <Segmented
        options={MEAL_TYPES.map(m => ({ value: m.value, label: m.label }))}
        value={draft.mealType}
        onChange={mealType => draftStore.patch({ mealType })}
      />

      {recommend.isPending || recommend.isIdle ? (
        <View style={{ gap: 12 }}>
          <T v="small" color="textMuted" center>
            Looking at your day so far…
          </T>
          <Loading shape="cards" />
        </View>
      ) : recommend.isError ? (
        <ErrorState error={recommend.error} onRetry={() => mutate({ mealType: draft.mealType, count: 3 })} />
      ) : recommend.data.suggestions.length === 0 ? (
        <Empty icon="bulb-outline" title="No ideas right now" hint="Try another meal, or search for a food instead." />
      ) : (
        <>
          {recommend.data.suggestions.map((s, i) => {
            const totals = sumNutrients(s.items);
            return (
              <Card key={i} style={{ gap: 10 }}>
                <View style={{ gap: 4 }}>
                  <T v="strong">{s.title}</T>
                  <T v="small" color="textMuted">
                    {s.reason}
                  </T>
                </View>
                <T v="small" num>
                  {fmt(totals.caloriesKcal)} kcal
                  <T v="small" color="textMuted" num>
                    {'  ·  '}
                    {fmt(totals.proteinG)} g protein · {fmt(totals.carbsG)} g carbs · {fmt(totals.fatG)} g fat · {fmt(totals.fiberG ?? 0)} g fibre
                  </T>
                </T>
                <Button title="Use this" variant="secondary" small onPress={() => use(s)} style={{ alignSelf: 'flex-start' }} />
              </Card>
            );
          })}
          <T v="caption" color="textFaint" center>
            Suggestions are estimates. You can adjust everything before saving.
          </T>
        </>
      )}
    </Screen>
  );
}
