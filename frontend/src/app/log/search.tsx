import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import type { Food, FoodRatings, PlanItem } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { PlannedPicks } from '@/components/PlannedPicks';
import { Screen } from '@/components/Screen';
import { ScorePill } from '@/components/Score';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Field, InlineError, Loading, Segmented } from '@/components/ui';
import { useAiStatus, useClosestFoods, useEstimateFood, useFavoriteFoods, useFoodSearch, usePlanToday, useRecentFoods, useToggleFavorite } from '@/hooks/queries';
import { today } from '@/lib/dates';
import { draftStore, foodPicker, useDraft } from '@/lib/draft';
import { foodLabel, foodToItem } from '@/lib/nutrition';
import { useOfflineStatus } from '@/lib/offline';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';
import { goBack } from '@/lib/nav';

export default function Search() {
  const { c } = useTheme();
  const { then } = useLocalSearchParams<{ then?: string }>();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'recent' | 'favorites'>('recent');
  const toggleFavorite = useToggleFavorite();
  const estimate = useEstimateFood();
  const aiOn = useAiStatus().data?.available !== false;

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const searching = query.length > 0;
  const results = useFoodSearch(query);
  const recent = useRecentFoods();
  const favorites = useFavoriteFoods();
  const showFavorites = !searching && tab === 'favorites';
  const list = searching ? results : showFavorites ? favorites : recent;
  const { online } = useOfflineStatus();
  const queryClient = useQueryClient();

  /** Offline, a new search cannot run: look through every food this phone has already loaded. */
  function savedFoods(): Food[] {
    const seen = new Map<string, Food>();
    for (const [, data] of queryClient.getQueriesData<Food[] | Food | FoodRatings>({ queryKey: ['foods'] })) {
      const foods = Array.isArray(data) ? data : data && 'foods' in data ? data.foods : data ? [data] : [];
      for (const food of foods) seen.set(food.id, food);
    }
    const q = query.toLowerCase();
    return [...seen.values()].filter(f => !q || `${f.brand ?? ''} ${f.name}`.toLowerCase().includes(q));
  }

  // Nothing by its letters: foods that mean the same are offered instead, from any language.
  const noneFound = searching && query === text.trim() && !results.isPlaceholderData && results.data?.length === 0;
  const closest = useClosestFoods(query, noneFound && aiOn && online).data;
  const suggesting = noneFound && !!closest?.length;

  // With nothing logged yet there are no recents, so fall back to the full list.
  const foods =
    !online && !list.data
      ? savedFoods()
      : searching
        ? suggesting
          ? closest
          : results.data
        : showFavorites
          ? favorites.data
          : recent.data?.length
            ? recent.data
            : results.data;
  const waiting = list.isPending && online;

  // A name that is not in the list can still be added: the AI works out its nutrition and it
  // joins the list for next time. Without AI (or offline) the user types the values instead.
  const typed = query.replace(/\s+/g, ' ');
  const isNew = typed.length >= 2 && !foods?.some(f => f.name.toLowerCase() === typed.toLowerCase());
  const canEstimate = aiOn && online;

  function addByName() {
    if (!canEstimate) return router.push({ pathname: '/log/food', params: { name: typed } });
    estimate.mutate(typed, { onSuccess: pick });
  }

  function pick(food: Food) {
    tap();
    foodPicker.pick(foodToItem(food));
    if (then === 'review') router.replace('/log/review');
    else goBack();
  }

  // While a meal is being logged for today, what the user's plan says for that meal is offered first.
  const draft = useDraft();
  const plan = usePlanToday().data;
  const planned = foodPicker.forMeal() && draft.logDate === today() && !draft.editId ? plan?.meals.find(m => m.mealType === draft.mealType) : undefined;

  function pickPlanned(item: PlanItem) {
    const { id, dayIndex: _day, mealType: _meal, cookingInstructions: _how, ...food } = item;
    // The meal then counts as the planned one, whatever else is added to it.
    draftStore.patch({ mealPlanItemId: draft.mealPlanItemId ?? id ?? null, items: [...draft.items, food] });
    if (then === 'review') router.replace('/log/review');
    else goBack();
  }

  return (
    <Screen
      nav="back"
      title="Add food"
      right={
        <Pressable accessibilityRole="button" accessibilityLabel="Create a food" hitSlop={12} onPress={() => router.push('/log/food')}>
          <Ionicons name="create-outline" size={22} color={c.brand} />
        </Pressable>
      }
    >
      <Field value={text} onChangeText={setText} placeholder="Search foods" autoFocus autoCorrect={false} returnKeyType="search" accessibilityLabel="Search foods" />

      {!searching && (
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'recent', label: recent.data?.length ? 'Recent' : 'All foods' },
            { value: 'favorites', label: 'Favourites' },
          ]}
        />
      )}

      {!searching && planned && plan?.plan && <PlannedPicks plan={plan.plan} meal={planned} onAdd={pickPlanned} />}

      {isNew && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add ${typed} as a new food`}
          disabled={estimate.isPending}
          onPress={addByName}
          style={({ pressed }) => [styles.addNew, { backgroundColor: c.brandSoft, opacity: pressed ? 0.7 : 1 }]}
        >
          {estimate.isPending ? <ActivityIndicator color={c.brand} /> : <Ionicons name={canEstimate ? 'sparkles' : 'add'} size={20} color={c.brand} />}
          <View style={{ flex: 1 }}>
            <T v="strong" color="brand" numberOfLines={1}>
              {estimate.isPending ? `Working out "${typed}"…` : `Add "${typed}"`}
            </T>
            <T v="caption" color="textMuted">
              {estimate.isPending
                ? 'This takes a few seconds.'
                : canEstimate
                  ? 'Not in the list? We work out its nutrition and add it for next time.'
                  : 'Not in the list? Add it with its nutrition values.'}
            </T>
          </View>
        </Pressable>
      )}
      {estimate.isError && (
        <>
          <InlineError error={estimate.error} />
          <Button
            title={`Enter "${typed}" yourself`}
            variant="secondary"
            small
            onPress={() => router.push({ pathname: '/log/food', params: { name: typed } })}
            style={{ alignSelf: 'flex-start' }}
          />
        </>
      )}

      {suggesting && (
        <T v="label" color="textMuted">
          Did you mean?
        </T>
      )}

      {waiting ? (
        <Loading shape="list" />
      ) : list.isError && online ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !foods?.length ? (
        showFavorites ? (
          <Empty icon="heart-outline" title="No favourites yet" hint="Tap the heart next to a food to keep it here." />
        ) : (
          <Empty
            icon="search-outline"
            title={searching ? `"${query}" is not in the list yet` : 'Search for a food'}
            hint={searching ? 'Use the button above to add it.' : 'Type a food. If it is not in the list, you can add it.'}
          />
        )
      ) : (
        <Card padded={false}>
          {foods.map((food, i) => (
            <View key={food.id} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add ${food.name}`}
                onPress={() => pick(food)}
                style={({ pressed }) => [{ flex: 1, gap: 2 }, pressed && { opacity: 0.6 }]}
              >
                <T numberOfLines={1}>{foodLabel(food)}</T>
                <T v="caption" color="textMuted" num>
                  {fmt(food.caloriesKcal)} kcal · {food.servingQty} {food.servingUnit}
                  {food.source === 'user' ? ' · yours' : ''}
                </T>
              </Pressable>
              {food.rating && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`See the rating of ${food.name}`}
                  hitSlop={8}
                  onPress={() => router.push({ pathname: '/ratings/[id]', params: { id: food.id, picking: '1' } })}
                >
                  <ScorePill rating={food.rating} small />
                </Pressable>
              )}
              {food.source === 'user' && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${food.name}`}
                  hitSlop={10}
                  onPress={() => router.push({ pathname: '/log/food', params: { id: food.id } })}
                >
                  <Ionicons name="create-outline" size={20} color={c.textFaint} />
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={food.isFavorite ? 'Remove from favourites' : 'Add to favourites'}
                hitSlop={10}
                onPress={() => toggleFavorite.mutate({ id: food.id, favorite: !food.isFavorite })}
              >
                <Ionicons name={food.isFavorite ? 'heart' : 'heart-outline'} size={20} color={food.isFavorite ? c.danger : c.textFaint} />
              </Pressable>
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  addNew: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64, borderRadius: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 60 },
});
