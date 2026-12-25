import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { openMeal } from '@/components/DayParts';
import { DayReportCard } from '@/components/DayReportCard';
import { Screen } from '@/components/Screen';
import { ErrorState, Loading } from '@/components/ui';
import { dayOfReport, useDailyReport, useDay } from '@/hooks/queries';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { isValidYmd, today } from '@/lib/dates';
import { useMealPhotos } from '@/lib/mealPhotos';

const REPORT_SHOWS = ['dashboard'];

/** The day's report on one page: the same card that is shared as a picture. */
export default function Report() {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date && isValidYmd(params.date) ? params.date : today();
  const report = useDailyReport(date);
  // The report carries the day. Only a server from before it did is asked for the day as well.
  const carried = report.data ? dayOfReport(report.data) : null;
  const asked = useDay(date, report.isSuccess && !carried);
  const day = carried ? { ...asked, data: carried, isPending: false as const, isError: false as const } : asked;
  const photos = useMealPhotos();
  // A meal opened from here and changed is shown as changed on the way back.
  useRefreshOnFocus(REPORT_SHOWS);

  if (report.isPending || day.isPending || report.isError || day.isError) {
    const failed = report.isError ? report : day.isError ? asked : null;
    return (
      <Screen nav="back" title="Daily report">
        {failed ? <ErrorState error={failed.error} onRetry={() => failed.refetch()} /> : <Loading shape="detail" />}
      </Screen>
    );
  }

  const firstName = profile?.firstName?.trim().split(/\s+/)[0] || profile?.username || undefined;

  return (
    <Screen
      nav="back"
      title="Daily report"
      footer={
        day.data.meals.length > 0 ? (
          <Button title="Share this report" icon="share-outline" onPress={() => router.push({ pathname: '/share', params: { date } })} />
        ) : undefined
      }
    >
      <DayReportCard
        day={day.data}
        insights={report.data.insights}
        activities={report.data.activities}
        runs={report.data.runs}
        firstName={firstName}
        photos={photos}
        // On this page the day can be gone into: a meal opens for editing, a tracked run opens its route.
        onMeal={id => {
          const meal = day.data.meals.find(m => m.id === id);
          if (meal) openMeal(meal);
        }}
        onRun={run => run.id && router.push({ pathname: '/run/[id]', params: { id: run.id } })}
      />
    </Screen>
  );
}
