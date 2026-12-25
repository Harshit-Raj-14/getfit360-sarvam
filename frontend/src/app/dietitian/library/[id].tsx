import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button } from '@/components/Button';
import { DayTabs, PlanMeals } from '@/components/PlanMeals';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { ErrorState, InlineError, Loading } from '@/components/ui';
import { useLibraryActions, useLibraryPlan } from '@/hooks/dietitian';
import { confirm } from '@/lib/confirm';
import { goBack } from '@/lib/nav';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';

/** One plan of the dietitian's library, day by day: to read, change, delete or send to clients. */
export default function LibraryPlanDetail() {
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const plan = useLibraryPlan(id);
  const { remove } = useLibraryActions();
  const [dayIndex, setDayIndex] = useState(1);
  const [error, setError] = useState<unknown>(null);

  if (!plan.data) {
    return (
      <Screen nav="back" title="Plan">
        {plan.isError ? <ErrorState error={plan.error} onRetry={() => plan.refetch()} /> : <Loading shape="detail" />}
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
    const yes = await confirm(`Delete ${data.name}?`, 'It leaves your library. The copies your clients already have stay with them.', 'Delete');
    if (!yes) return;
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
      title="Library plan"
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit plan"
            hitSlop={12}
            onPress={() => router.push({ pathname: '/dietitian/library/edit', params: { planId: data.id } })}
          >
            <Ionicons name="create-outline" size={22} color={c.brand} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Delete plan" hitSlop={12} onPress={onDelete}>
            <Ionicons name="trash-outline" size={21} color={c.danger} />
          </Pressable>
        </View>
      }
      footer={
        <>
          <InlineError error={error} />
          <Button title="Send to clients" icon="send" onPress={() => router.push({ pathname: '/dietitian/library/send', params: { planId: data.id } })} />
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
        <T v="small" color={data.sentToClients > 0 ? 'brand' : 'textMuted'}>
          {data.sentToClients === 0 ? 'No client has this plan yet.' : data.sentToClients === 1 ? '1 client has this plan.' : `${data.sentToClients} clients have this plan.`}
        </T>
      </View>

      {data.durationDays > 1 && <DayTabs days={data.durationDays} value={shownDay} onChange={setDayIndex} />}

      <PlanMeals items={dayItems} />
      {dayItems.length === 0 && <T color="textMuted">Nothing is planned for this day yet.</T>}
    </Screen>
  );
}
