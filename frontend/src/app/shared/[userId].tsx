import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { ShareDirection, ShareListItem } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { DayReportCard, snapshotDay } from '@/components/DayReportCard';
import { MonthCalendar } from '@/components/MonthCalendar';
import { SendReportSheet } from '@/components/SendReportSheet';
import { Sheet } from '@/components/Sheet';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, InlineError, Loading } from '@/components/ui';
import { useShareActions, useSharedReport, useShareList } from '@/hooks/queries';
import { confirm } from '@/lib/confirm';
import { dayLabel, fromYmd, longDate } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { toast } from '@/lib/toast';
import { radius, useTheme } from '@/theme';

const NO_PHOTOS = {};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Every report between this user and one other person, newest first: a strip of the days to
 * pick from, arrows to step between them, and the chosen day's report underneath.
 */
export default function SharedWithPerson() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ userId: string; direction?: string }>();
  const direction: ShareDirection = params.direction === 'out' ? 'out' : 'in';
  const list = useShareList(params.userId, direction);
  const { remove } = useShareActions();
  /** The report on screen; the newest until another is picked. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The calendar for jumping straight to a day, however far back. */
  const [calendar, setCalendar] = useState(false);
  const [sending, setSending] = useState(false);

  const reports = list.data?.reports ?? [];
  const at = Math.max(0, reports.findIndex(r => r.id === picked));
  const current: ShareListItem | undefined = reports[at];
  const shared = useSharedReport(current?.id ?? null);

  if (list.isPending || list.isError) {
    return (
      <Screen nav="back" title="Shared reports">
        {list.isPending ? <Loading shape="detail" /> : <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      </Screen>
    );
  }

  const person = list.data.user;

  async function takeBack(report: ShareListItem) {
    const question =
      direction === 'out'
        ? [`Stop sharing ${dayLabel(report.date)}?`, `${person.name} will no longer see this report.`, 'Stop sharing']
        : ['Remove this report?', 'It is removed from your list.', 'Remove'];
    if (!(await confirm(question[0], question[1], question[2]))) return;
    remove.mutate(report.id, {
      onSuccess: () => {
        toast(direction === 'out' ? 'No longer shared' : 'Report removed');
        setPicked(null);
        if (reports.length === 1) goBack();
      },
    });
  }

  const step = (by: 1 | -1) => {
    const next = reports[at + by];
    if (next) {
      tap();
      setPicked(next.id);
    }
  };

  return (
    <Screen
      nav="back"
      title={direction === 'in' ? `From ${person.name}` : `To ${person.name}`}
      right={
        reports.length > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Pick a day from the calendar" hitSlop={10} onPress={() => setCalendar(true)}>
            <Ionicons name="calendar-outline" size={22} color={c.text} />
          </Pressable>
        ) : undefined
      }
      footer={
        direction === 'out' ? (
          <Button title={`Share another report with ${person.name}`} icon="paper-plane-outline" onPress={() => setSending(true)} />
        ) : undefined
      }
    >
      {/* Months of reports: the days that have one are marked, and a tap goes straight there. */}
      <Sheet visible={calendar} onClose={() => setCalendar(false)} title="Go to a day">
        <MonthCalendar
          selected={current?.date}
          marked={new Set(reports.map(r => r.date))}
          onlyMarked
          onPick={date => {
            const found = reports.find(r => r.date === date);
            if (found) setPicked(found.id);
            setCalendar(false);
          }}
        />
        <T v="caption" color="textMuted" center>
          Days with a dot have a report. Use the arrows to go back month by month.
        </T>
      </Sheet>
      {direction === 'out' && <SendReportSheet visible={sending} onClose={() => setSending(false)} to={person.username} />}

      {reports.length === 0 ? (
        <Card>
          <Empty
            icon="documents-outline"
            title="No reports yet"
            hint={direction === 'in' ? `Reports from ${person.name} show here.` : `Reports you share with ${person.name} show here.`}
          />
        </Card>
      ) : (
        <>
          {/* The days there are reports for, newest first. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.days}>
            {reports.map((report, i) => {
              const selected = i === at;
              const day = fromYmd(report.date);
              return (
                <Pressable
                  key={report.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${longDate(report.date)}${report.seen ? '' : ', new'}`}
                  onPress={() => {
                    tap();
                    setPicked(report.id);
                  }}
                  style={[styles.day, { backgroundColor: selected ? c.brand : c.surface, borderColor: selected ? c.brand : c.border }]}
                >
                  <T v="caption" style={{ color: selected ? c.onBrand : c.textMuted }}>
                    {MONTHS[day.getMonth()]}
                  </T>
                  <T v="strong" num style={{ color: selected ? c.onBrand : c.text }}>
                    {day.getDate()}
                  </T>
                  {!report.seen && <View style={[styles.dot, { backgroundColor: c.danger }]} />}
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.pager}>
            {/* Older is to the left, as on a calendar. */}
            <Arrow icon="chevron-back" label="Older report" disabled={at >= reports.length - 1} onPress={() => step(1)} />
            <View style={{ flex: 1, alignItems: 'center' }}>
              <T v="strong">{current ? dayLabel(current.date) : ''}</T>
              <T v="caption" color="textMuted">
                {current?.auto ? 'Auto shared' : direction === 'in' ? `Shared by ${person.name}` : `Shared with ${person.name}`} · {at + 1} of {reports.length}
              </T>
            </View>
            <Arrow icon="chevron-forward" label="Newer report" disabled={at === 0} onPress={() => step(-1)} />
          </View>

          {shared.isPending ? (
            <Loading shape="detail" />
          ) : shared.isError ? (
            <ErrorState error={shared.error} onRetry={() => shared.refetch()} />
          ) : (
            <DayReportCard
              day={snapshotDay(shared.data.report)}
              insights={shared.data.report.insights}
              activities={shared.data.report.activities}
              runs={shared.data.report.runs}
              firstName={shared.data.report.firstName ?? shared.data.from.name}
              photos={NO_PHOTOS}
            />
          )}

          <InlineError error={remove.error} />
          {current && !current.auto && (
            <Button
              title={direction === 'out' ? 'Stop sharing this report' : 'Remove from my list'}
              variant="ghost"
              small
              onPress={() => takeBack(current)}
              loading={remove.isPending}
            />
          )}
        </>
      )}
    </Screen>
  );
}

function Arrow({ icon, label, disabled, onPress }: { icon: 'chevron-back' | 'chevron-forward'; label: string; disabled: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={10}
      onPress={onPress}
      style={[styles.arrow, { backgroundColor: c.surface, opacity: disabled ? 0.35 : 1 }]}
    >
      <Ionicons name={icon} size={18} color={c.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -20, flexGrow: 0 },
  days: { gap: 8, paddingHorizontal: 20 },
  day: { width: 54, alignItems: 'center', paddingVertical: 8, borderRadius: radius.sm, borderWidth: 1 },
  dot: { position: 'absolute', top: 5, right: 5, width: 8, height: 8, borderRadius: 4 },
  pager: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  arrow: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
