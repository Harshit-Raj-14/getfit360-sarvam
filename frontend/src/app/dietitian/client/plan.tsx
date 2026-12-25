import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button } from '@/components/Button';
import { DayTabs, PlanMeals } from '@/components/PlanMeals';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { ErrorState, InlineError, Loading } from '@/components/ui';
import { useClientPlan, useClientPlanActions } from '@/hooks/dietitian';
import { confirm } from '@/lib/confirm';
import { goBack } from '@/lib/nav';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';

/** One of a client's meal plans, day by day, as the dietitian sees it: to read, start, stop, change or delete. */
export default function ClientPlanDetail() {
  const { c } = useTheme();
  const { clientId, planId, name } = useLocalSearchParams<{ clientId: string; planId: string; name?: string }>();
  const who = name || 'your client';
  const plan = useClientPlan(clientId, planId);
  const { activate, deactivate, remove } = useClientPlanActions(clientId);
  const [dayIndex, setDayIndex] = useState(1);
  const [error, setError] = useState<unknown>(null);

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
  const dayProtein = dayItems.reduce((s, i) => s + i.proteinG, 0);

  async function onDelete() {
    if (!(await confirm(`Delete ${data.name}?`, `It is removed from ${who}'s meal plans too. Meals already logged from it stay in their diary.`, 'Delete'))) return;
    remove.mutate(data.id, {
      onSuccess: () => {
        toast('Plan deleted');
        goBack();
      },
      onError: setError,
    });
  }

  return (
    <Screen
      nav="back"
      title="Plan"
      right={
        // A ready-made plan belongs to the app: it can be followed, not changed or deleted.
        !data.isTemplate ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit plan"
              hitSlop={12}
              onPress={() => router.push({ pathname: '/dietitian/plan', params: { clientId, planId: data.id, name: who } })}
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
              onPress={() => deactivate.mutate(undefined, { onSuccess: () => toast(`${who} is no longer following a plan`), onError: setError })}
            />
          ) : (
            <Button
              title="Use this plan"
              loading={activate.isPending}
              onPress={() => activate.mutate(data.id, { onSuccess: () => toast(`${who} is now following ${data.name}`), onError: setError })}
            />
          )}
        </>
      }
    >
      <View style={{ gap: 6 }}>
        <T v="title">{data.name}</T>
        {!!data.description && <T color="textMuted">{data.description}</T>}
        <T v="small" color="textMuted" num>
          {fmt(dayKcal)} kcal and {fmt(dayProtein)} g protein {data.durationDays > 1 ? `on day ${shownDay}` : 'a day'}
          {data.durationDays > 1 ? ` · repeats every ${data.durationDays} days` : ' · same every day'}
        </T>
        <T v="small" color={data.isActive ? 'brand' : 'textMuted'}>
          {data.isActive ? `${who} is following this plan.` : `${who} is not following this plan.`}
          {data.fromDietitian ? ' You made it.' : ''}
        </T>
      </View>

      {data.durationDays > 1 && <DayTabs days={data.durationDays} value={shownDay} onChange={setDayIndex} />}

      {/* The chef's hats open the cooking instructions, as they do for the client. */}
      <PlanMeals items={dayItems} />
      {dayItems.length === 0 && <T color="textMuted">Nothing is planned for this day yet.</T>}
    </Screen>
  );
}
