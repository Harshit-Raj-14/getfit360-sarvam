import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import React, { useRef, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { ApiError } from '@/api/errors';
import type { DayDashboard, ExerciseLog, ReportFormat, ReportInsights } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { DayReportCard } from '@/components/DayReportCard';
import { PostMessage } from '@/components/PostMessage';
import { SendReportSheet } from '@/components/SendReportSheet';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, ErrorState, InlineError, Loading } from '@/components/ui';
import { useCreatePost, useDailyReport, useDay, useExercise, useSendReport, useSettings } from '@/hooks/queries';
import { isValidYmd, longDate, today } from '@/lib/dates';
import { describeLog, logName } from '@/lib/exercise';
import { useMealPhotos } from '@/lib/mealPhotos';
import { MEAL_TYPES } from '@/lib/meals';
import { fetchReportFile } from '@/lib/reportFile';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';

/** The day as plain text, for places that cannot take a picture. */
function dayAsText(day: DayDashboard, exercise: ExerciseLog[] = [], insights?: ReportInsights): string {
  const lines = [`My day on ${longDate(day.date)}`, ''];
  if (insights) lines.push(insights.headline, '');
  for (const type of MEAL_TYPES) {
    const meals = day.meals.filter(m => m.mealType === type.value);
    if (!meals.length) continue;
    const kcal = meals.reduce((s, m) => s + m.totals.caloriesKcal, 0);
    lines.push(`${type.label} (${fmt(kcal)} kcal): ${meals.flatMap(m => m.items.map(i => i.name)).join(', ')}`);
  }
  lines.push('');
  lines.push(
    `Total: ${fmt(day.totals.caloriesKcal)} kcal · ${fmt(day.totals.proteinG)} g protein · ${fmt(day.totals.carbsG)} g carbs · ${fmt(day.totals.fatG)} g fat · ${fmt(day.totals.fiberG ?? 0)} g fibre`,
  );
  if (exercise.length) {
    lines.push('', 'Activity:');
    for (const log of exercise) {
      const detail = describeLog(log);
      lines.push(`${logName(log)}${detail ? ` (${detail})` : ''}: ${fmt(log.caloriesKcal)} kcal`);
    }
  }
  if (day.exercise?.steps) lines.push(`Steps: ${fmt(day.exercise.steps)}`);
  if (day.exercise?.burnedKcal) lines.push(`Burned: ${fmt(day.exercise.burnedKcal)} kcal`);
  if (day.water?.totalMl) lines.push(`Water: ${fmt(day.water.totalMl)} ml`);
  if (insights) {
    const sections: [string, ReportInsights['good']][] = [
      ['What went well', insights.good],
      ['What to work on', insights.bad],
      [insights.status === 'in_progress' ? 'Still to do today' : 'Plan for tomorrow', insights.tips],
    ];
    for (const [title, items] of sections) {
      if (items.length) lines.push('', `${title}:`, ...items.map(i => `- ${i.text}`));
    }
    lines.push('', insights.motivation);
  }
  lines.push('', 'Tracked with GetFit 360');
  return lines.join('\n');
}

/** A day's report, ready to send: as a picture or a PDF, to WhatsApp, by email or to the community. */
export default function ShareDay() {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date && isValidYmd(params.date) && params.date <= today() ? params.date : today();
  const day = useDay(date);
  // Extras: the card still draws the day's totals without them.
  const exercise = useExercise(date);
  const report = useDailyReport(date);
  const settings = useSettings();
  const photos = useMealPhotos();
  const card = useRef<View>(null);
  /** Which button is working, so only that one shows it. */
  const [busy, setBusy] = useState<'share' | 'whatsapp' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const post = useCreatePost();
  const email = useSendReport();
  /** Null until the user chooses to post to the community; then the words to go with the report. */
  const [message, setMessage] = useState<string | null>(null);
  /** The sheet that asks for a username to send this report to. */
  const [sending, setSending] = useState(false);

  if (day.isPending || day.isError) {
    return (
      <Screen nav="back" title="Share your day">
        {day.isPending ? <Loading shape="detail" /> : <ErrorState error={day.error} onRetry={() => day.refetch()} />}
      </Screen>
    );
  }

  const d = day.data;
  const firstName = profile?.firstName || profile?.username || undefined;
  // The format chosen in settings; a picture unless the user asked for a PDF.
  const format: ReportFormat = settings.data?.reportFormat ?? 'image';
  const onPhone = Platform.OS !== 'web';
  const hasMeals = d.meals.length > 0;

  async function shareText() {
    const message = dayAsText(d, exercise.data?.logs, report.data?.insights);
    try {
      await Share.share({ message });
    } catch {
      // Browsers without a share sheet: put it on the clipboard instead.
      await navigator.clipboard?.writeText(message);
      toast('Copied. Paste it anywhere to share');
    }
  }

  /** Hands the report to another app. The picture is this card; the PDF is drawn by the server from the same day. */
  async function send(as: ReportFormat, button: 'share' | 'whatsapp') {
    setError(null);
    setBusy(button);
    try {
      // Browsers cannot hand a file to another app, so they share the same day as text.
      if (!onPhone || !(await Sharing.isAvailableAsync())) return await shareText();
      if (as === 'pdf') {
        const file = await fetchReportFile(d.date, 'pdf');
        await Sharing.shareAsync(file.uri, { mimeType: file.mimeType, UTI: 'com.adobe.pdf', dialogTitle: 'Share your report' });
      } else {
        const uri = await captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' });
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your report' });
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : as === 'pdf'
            ? "The PDF couldn't be made. Check your connection, or share it as a picture or as text."
            : "The picture couldn't be made. Try sharing as text instead.",
      );
    } finally {
      setBusy(null);
    }
  }

  /** The server emails the report: the email itself looks like the report, with the PDF attached. */
  async function emailIt() {
    setError(null);
    try {
      const { sent } = await email.mutateAsync({ date: d.date, email: true, push: false });
      if (sent.email) toast('Sent to your email, with the PDF attached');
      else setError("The email couldn't be sent. Check that your account has an email address.");
    } catch (err) {
      setError(err);
    }
  }

  /** Shares the report with the community. The server draws it as a picture from the day's data, and the feed shows that. */
  async function postToCommunity() {
    setError(null);
    try {
      await post.mutateAsync({ kind: 'report', message: message?.trim() || undefined, logDate: d.date });
      toast('Shared to the community');
      router.replace('/community');
    } catch (err) {
      setError(err instanceof ApiError ? err : "The report couldn't be posted. Please try again.");
    }
  }

  return (
    <Screen
      nav="back"
      title="Share your day"
      footer={
        <>
          <InlineError error={error} />
          {message !== null ? (
            <Button title="Post to community" icon="people-outline" onPress={postToCommunity} loading={post.isPending} />
          ) : (
            hasMeals && (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button title="Share in GetFit 360" icon="paper-plane-outline" small style={{ flex: 1 }} onPress={() => setSending(true)} />
                <Button title="Community" icon="people-outline" variant="secondary" small style={{ flex: 1 }} onPress={() => setMessage('')} />
              </View>
            )
          )}
          <Button
            title={!onPhone ? 'Share' : format === 'pdf' ? 'Share as PDF' : 'Share as picture'}
            icon="share-outline"
            variant={message !== null ? 'secondary' : 'primary'}
            onPress={() => send(format, 'share')}
            loading={busy === 'share'}
            disabled={!hasMeals || busy !== null}
          />
          {hasMeals && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {onPhone && (
                <Button
                  title="WhatsApp (PDF)"
                  icon="logo-whatsapp"
                  variant="secondary"
                  small
                  style={{ flex: 1 }}
                  onPress={() => send('pdf', 'whatsapp')}
                  loading={busy === 'whatsapp'}
                  disabled={busy !== null}
                />
              )}
              <Button title="Email it to me" icon="mail-outline" variant="secondary" small style={{ flex: 1 }} onPress={emailIt} loading={email.isPending} />
            </View>
          )}
          {onPhone && hasMeals && <Button title="Share as text instead" variant="ghost" small onPress={shareText} />}
        </>
      }
    >
      <DayReportCard
        ref={card}
        day={d}
        insights={report.data?.insights}
        activities={report.data?.activities}
        runs={report.data?.runs}
        firstName={firstName}
        photos={photos}
      />

      {message !== null && (
        <Card>
          <PostMessage value={message} onChange={setMessage} />
        </Card>
      )}

      <SendReportSheet visible={sending} onClose={() => setSending(false)} date={d.date} />

      {!hasMeals && <InlineError error="Nothing is logged on this day yet, so there is no report to share. Log a meal first, or pick another day from the Diary." />}

      <T v="small" color="textMuted" center>
        {!onPhone
          ? 'In the browser your day is shared as text. The phone app sends it as a picture or a PDF.'
          : `Share sends a ${format === 'pdf' ? 'PDF' : 'picture'}; change that in Meal and water reminders. WhatsApp and email get a PDF.`}
      </T>
    </Screen>
  );
}
