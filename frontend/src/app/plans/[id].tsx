import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button } from '@/components/Button';
import { DayTabs, PlanMeals } from '@/components/PlanMeals';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { ErrorState, InlineError, Loading } from '@/components/ui';
import { usePlan, usePlanActions } from '@/hooks/queries';
import { confirm } from '@/lib/confirm';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';
import { goBack } from '@/lib/nav';

export default function PlanDetail() {
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const plan = usePlan(id);
  const { activate, deactivate, remove, logDay } = usePlanActions();
  const [dayIndex, setDayIndex] = useState(1);
  const [error, setError] = useState<unknown>(null);
  const [logged, setLogged] = useState<number | null>(null);

  if (plan.isPending || plan.isError) {
    return (
      <Screen nav="back" title="Plan">
        {plan.isPending ? <Loading shape="detail" /> : <ErrorState error={plan.error} onRetry={() => plan.refetch()} />}
      </Screen>
    );
  }

  const data = plan.data;
  // An edit can shorten the plan while this screen is open.
  const shownDay = Math.min(dayIndex, data.durationDays);
  const dayItems = (data.items ?? []).filter(i => i.dayIndex === shownDay);
  const dayKcal = dayItems.reduce((s, i) => s + i.caloriesKcal, 0);

  async function onDelete() {
    if (!(await confirm('Delete this plan?', 'Meals you already logged from it stay in your diary.', 'Delete'))) return;
    remove.mutate(data.id, { onSuccess: () => goBack(), onError: setError });
  }

  function onLogDay() {
    setError(null);
    setLogged(null);
    logDay.mutate({ id: data.id, dayIndex: shownDay }, { onSuccess: meals => setLogged(meals.length), onError: setError });
  }

  return (
    <Screen
      nav="back"
      title="Plan"
      right={
        !data.isTemplate ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit plan"
              hitSlop={12}
              onPress={() => router.push({ pathname: '/plans/edit', params: { id: data.id } })}
            >
              <Ionicons name="create-outline" size={22} color={c.brand} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Delete plan" hitSlop={12} onPress={onDelete}>
              <Ionicons name="trash-outline" size={21} color={c.danger} />
            </Pressable>
          </View>
        ) : undefined
      }
      footer={
        <>
          <InlineError error={error} />
          {data.isActive ? (
            <Button
              title="Stop using this plan"
              variant="secondary"
              loading={deactivate.isPending}
              onPress={() => deactivate.mutate(undefined, { onError: setError })}
            />
          ) : (
            <Button
              title="Use this plan"
              loading={activate.isPending}
              onPress={() => activate.mutate(data.id, { onError: setError })}
            />
          )}
        </>
      }
    >
      <View style={{ gap: 6 }}>
        <T v="title">{data.name}</T>
        {data.description && <T color="textMuted">{data.description}</T>}
        <T v="small" color="textMuted">
          {fmt(dayKcal)} kcal {data.durationDays > 1 ? `on day ${shownDay}` : 'a day'}
          {data.durationDays > 1 ? ` · repeats every ${data.durationDays} days` : ' · same every day'}
          {data.isActive ? ' · your active plan' : ''}
        </T>
        {data.fromDietitian && (
          <T v="small" color="brand">
            Made for you by your dietitian. Tap a chef&apos;s hat on a food to see how to cook it.
          </T>
        )}
      </View>

      {data.durationDays > 1 && <DayTabs days={data.durationDays} value={shownDay} onChange={setDayIndex} />}

      <PlanMeals items={dayItems} fromDietitian={data.fromDietitian} />

      {dayItems.length > 0 && (
        <Button
          title={data.durationDays > 1 ? `Log day ${shownDay} to today` : 'Log these meals to today'}
          variant="secondary"
          small
          icon="checkmark"
          loading={logDay.isPending}
          onPress={onLogDay}
          style={{ alignSelf: 'flex-start' }}
        />
      )}
      {logged !== null && (
        <T v="small" color="textMuted">
          Added {logged} {logged === 1 ? 'meal' : 'meals'} to today&apos;s diary.
        </T>
      )}
    </Screen>
  );
}
