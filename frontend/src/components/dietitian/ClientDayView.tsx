import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientDay } from '@/api/dietitianTypes';
import type { DailyReport, InputMethod, Meal } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { DayReportCard } from '@/components/DayReportCard';
import { MonthCalendar } from '@/components/MonthCalendar';
import { Sheet } from '@/components/Sheet';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Loading } from '@/components/ui';
import { useClientDay, useClientProgress } from '@/hooks/dietitian';
import { addDays, dayLabel, longDate, today } from '@/lib/dates';
import { activityIcon, formatMinutes } from '@/lib/exercise';
import { MEAL_TYPES, METRICS } from '@/lib/meals';
import { fmt } from '@/lib/units';
import { radius, useTheme } from '@/theme';
import { ClientDayStrip } from './ClientDayStrip';

type Icon = keyof typeof Ionicons.glyphMap;

/** How far back the calendar marks the days with a meal logged. Any earlier day can still be opened. */
const CALENDAR_DAYS = 180;

/** A client's meal photos stay on the client's phone, so the report is drawn without any. */
const NO_PHOTOS: Record<string, string> = {};

const HOW_LOGGED: Record<InputMethod, string> = {
  typed: 'Typed',
  voice: 'Spoken',
  camera: 'From a photo',
  meal_plan: 'From the plan',
  manual: 'Entered by hand',
};

/** "8:05 am", in the time of the phone that is looking. */
function clock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

interface Props {
  clientId: string;
  /** The client's first name, for the wording. */
  name: string;
  date: string;
  onDate: (date: string) => void;
  /** Opens the conversation with the client, with the start of a message already typed. */
  onMessage: (draft?: string) => void;
}

/**
 * The Diary tab of a client's page: any day of theirs, read live and never changed from here.
 * The strip steps through the last week, the arrows go day by day and the calendar jumps months back.
 */
export function ClientDiary({ clientId, name, date, onDate, onMessage }: Props) {
  const { c } = useTheme();
  const [calendar, setCalendar] = useState(false);
  const day = useClientDay(clientId, date);
  const now = today();
  const isToday = date === now;

  const arrow = (dir: 1 | -1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dir > 0 ? 'Next day' : 'Previous day'}
      hitSlop={10}
      disabled={dir > 0 && isToday}
      onPress={() => {
        tap();
        onDate(addDays(date, dir));
      }}
      style={[styles.round, { backgroundColor: c.surface, opacity: dir > 0 && isToday ? 0.35 : 1 }]}
    >
      <Ionicons name={dir > 0 ? 'chevron-forward' : 'chevron-back'} size={18} color={c.text} />
    </Pressable>
  );

  return (
    <>
      <View style={styles.dateBar}>
        {arrow(-1)}
        <Pressable onPress={() => onDate(now)} accessibilityRole="button" accessibilityLabel="Go to today" style={{ flex: 1 }}>
          <T v="h2" center>
            {dayLabel(date)}
          </T>
          {!isToday && (
            <T v="caption" color="brand" center>
              Back to today
            </T>
          )}
        </Pressable>
        {arrow(1)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pick a day from the calendar"
          hitSlop={10}
          onPress={() => {
            tap();
            setCalendar(true);
          }}
          style={[styles.round, { backgroundColor: c.brandSoft }]}
        >
          <Ionicons name="calendar" size={18} color={c.brand} />
        </Pressable>
      </View>

      <ClientDayStrip clientId={clientId} date={date} onPick={onDate} />

      {day.isPending ? (
        <Loading shape="cards" />
      ) : day.isError ? (
        <ErrorState error={day.error} onRetry={() => day.refetch()} placed />
      ) : (
        <DayBody data={day.data} name={name} date={date} onMessage={onMessage} />
      )}

      {/* Only there while open, so the months of marks are asked for when the calendar is, not before. */}
      {calendar && <CalendarSheet clientId={clientId} name={name} date={date} onPick={onDate} onClose={() => setCalendar(false)} />}
    </>
  );
}

/** The month picker, with a dot on each day the client logged a meal. */
function CalendarSheet({
  clientId,
  name,
  date,
  onPick,
  onClose,
}: {
  clientId: string;
  name: string;
  date: string;
  onPick: (date: string) => void;
  onClose: () => void;
}) {
  const { c } = useTheme();
  const now = today();
  const progress = useClientProgress(clientId, addDays(now, 1 - CALENDAR_DAYS), now);
  const marked = useMemo(() => new Set(progress.data?.days.filter(d => d.logged).map(d => d.date)), [progress.data]);

  return (
    <Sheet visible onClose={onClose} title="Pick a day">
      <MonthCalendar
        selected={date}
        marked={marked}
        onPick={picked => {
          onPick(picked);
          onClose();
        }}
      />
      <View style={styles.legend}>
        <View style={[styles.dot, { backgroundColor: c.brand }]} />
        <T v="caption" color="textMuted" style={{ flex: 1 }}>
          {progress.isError
            ? 'The logged days could not be loaded. Any day can still be opened.'
            : progress.isPending
              ? 'Finding the days with a meal logged…'
              : `${name} logged a meal on ${marked.size} of the last ${CALENDAR_DAYS} days. Earlier days can be opened too.`}
        </T>
      </View>
    </Sheet>
  );
}

/** Everything about one day, once it has arrived. */
const DayBody = React.memo(function DayBody({
  data,
  name,
  date,
  onMessage,
}: {
  data: ClientDay;
  name: string;
  date: string;
  onMessage: (draft?: string) => void;
}) {
  const { c } = useTheme();
  const { day, report } = data;
  const isToday = date === today();
  const groups = useMemo(
    () => MEAL_TYPES.map(meta => ({ meta, meals: day.meals.filter(m => m.mealType === meta.value) })).filter(g => g.meals.length > 0),
    [day.meals],
  );
  const water = day.water ?? report.water;
  const exercise = day.exercise ?? report.exercise;
  const activities = report.activities ?? [];
  const moved = !!exercise && (exercise.burnedKcal > 0 || exercise.steps > 0 || exercise.minutes > 0);
  const [showReport, setShowReport] = useState(false);
  const message = () => onMessage(`About ${isToday ? 'today' : longDate(date)}: `);

  // A day with nothing at all in it says so plainly, in place of a report full of zeros.
  if (day.meals.length === 0 && water.totalMl === 0 && !moved) {
    return (
      <Card>
        <Empty
          icon="document-text-outline"
          title={isToday ? `${name} has not logged anything yet today` : `Nothing was logged on ${longDate(date)}`}
          hint={isToday ? 'Meals, water and activity show up here as soon as they are logged.' : 'No meals, water or activity on this day.'}
          action={
            <Button
              title={isToday ? 'Send a reminder' : 'Message about this day'}
              icon="chatbubble-ellipses-outline"
              variant="secondary"
              small
              onPress={message}
              style={{ marginTop: 4 }}
            />
          }
        />
      </Card>
    );
  }

  return (
    <>
      <Adherence report={report} waterMl={water.totalMl} waterGoalMl={water.goalMl} waterMet={water.goalMet} isToday={isToday} />

      <T v="h2" style={styles.heading}>
        Meals
      </T>
      {groups.length === 0 ? (
        <Card>
          <T color="textMuted" center>
            No meals logged on this day.
          </T>
        </Card>
      ) : (
        groups.map(g => <MealBlock key={g.meta.value} label={g.meta.label} icon={g.meta.icon} meals={g.meals} />)
      )}

      <Card style={{ gap: 10 }}>
        <View style={styles.line}>
          <Ionicons name="flame" size={20} color={c.fire} />
          <T v="strong" style={{ flex: 1 }}>
            Activity
          </T>
          <T v="label" color="textMuted" num>
            {fmt(exercise?.burnedKcal ?? 0)} kcal burned
          </T>
        </View>
        {moved && exercise && (exercise.steps > 0 || exercise.minutes > 0) && (
          <T v="small" color="textMuted" num>
            {[exercise.steps > 0 ? `${fmt(exercise.steps)} steps` : null, exercise.minutes > 0 ? `${formatMinutes(exercise.minutes)} active` : null]
              .filter(Boolean)
              .join(' · ')}
          </T>
        )}
        {activities.map(a => (
          <View key={a.key} style={[styles.line, styles.activity, { borderTopColor: c.border }]}>
            <Ionicons name={activityIcon(a.key)} size={18} color={c.textMuted} />
            <T style={{ flex: 1 }} numberOfLines={1}>
              {a.label}
            </T>
            <T v="small" color="textMuted" num>
              {[a.minutes > 0 ? formatMinutes(a.minutes) : null, `${fmt(a.caloriesKcal)} kcal`].filter(Boolean).join(' · ')}
            </T>
          </View>
        ))}
        {!moved && (
          <T v="small" color="textMuted">
            No activity logged.
          </T>
        )}
      </Card>

      {day.meals.length > 0 && (
        <>
          <T v="h2" style={styles.heading}>
            Nutrients
          </T>
          <Card style={{ paddingVertical: 6 }}>
            {METRICS.map((m, i) => {
              const target = day.targets?.[m.key] ?? null;
              return (
                <View key={m.value} style={[styles.nutrient, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                  <View style={[styles.dot, { backgroundColor: c[m.color] }]} />
                  <T style={{ flex: 1 }}>{m.label}</T>
                  <T v="label" num>
                    {fmt(day.totals[m.key] ?? 0)}
                  </T>
                  <T v="small" color="textMuted" num style={styles.nutrientGoal}>
                    {target !== null ? `of ${fmt(target)} ${m.unit}` : m.unit}
                  </T>
                </View>
              );
            })}
          </Card>
        </>
      )}

      <Button title={`Message ${name} about this day`} icon="chatbubble-ellipses-outline" variant="secondary" onPress={message} />

      {/* The card the client sees for the day: long, and mostly the numbers above, so it waits to be asked for. */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showReport }}
        onPress={() => {
          tap();
          setShowReport(open => !open);
        }}
        style={[styles.line, styles.reportToggle]}
      >
        <Ionicons name="document-text-outline" size={18} color={c.brand} />
        <T v="label" color="brand" style={{ flex: 1 }}>
          {showReport ? 'Hide' : 'Show'} the day report {name} sees
        </T>
        <Ionicons name={showReport ? 'chevron-up' : 'chevron-down'} size={16} color={c.brand} />
      </Pressable>
      {/* Read-only: without the open-a-meal and open-a-run handlers nothing on the card can be tapped. */}
      {showReport && <DayReportCard day={day} insights={report.insights} activities={activities} runs={report.runs} firstName={name} photos={NO_PHOTOS} />}
    </>
  );
});

type Mark = 'met' | 'missed' | 'open' | 'none';

const MARK: Record<Mark, { icon: Icon; text: string }> = {
  met: { icon: 'checkmark-circle', text: 'On target' },
  missed: { icon: 'close-circle', text: 'Missed' },
  open: { icon: 'time-outline', text: 'In progress' },
  none: { icon: 'remove-circle-outline', text: 'No goal' },
};

/** The three things a day is judged on, at a glance: calories, protein and water. */
function Adherence({
  report,
  waterMl,
  waterGoalMl,
  waterMet,
  isToday,
}: {
  report: DailyReport;
  waterMl: number;
  waterGoalMl: number;
  waterMet: boolean;
  isToday: boolean;
}) {
  const { c } = useTheme();
  const { totals, targets } = report;
  // Today is still being lived: a goal not reached yet is not a goal missed.
  const mark = (hasGoal: boolean, met: boolean): Mark => (!hasGoal ? 'none' : met ? 'met' : isToday ? 'open' : 'missed');
  const tiles: { label: string; mark: Mark; value: string }[] = [
    {
      label: 'Calories',
      mark: mark(!!targets, report.caloriesMet),
      value: targets ? `${fmt(totals.caloriesKcal)} / ${fmt(targets.caloriesKcal)} kcal` : `${fmt(totals.caloriesKcal)} kcal`,
    },
    {
      label: 'Protein',
      mark: mark(!!targets && targets.proteinG > 0, report.proteinMet),
      value: targets && targets.proteinG > 0 ? `${fmt(totals.proteinG)} / ${fmt(targets.proteinG)} g` : `${fmt(totals.proteinG)} g`,
    },
    {
      label: 'Water',
      mark: mark(waterGoalMl > 0, waterMet),
      value: waterGoalMl > 0 ? `${fmt(waterMl / 1000, 1)} / ${fmt(waterGoalMl / 1000, 1)} L` : `${fmt(waterMl / 1000, 1)} L`,
    },
  ];

  return (
    <View style={styles.tiles}>
      {tiles.map(t => {
        const color = t.mark === 'met' ? c.brand : t.mark === 'missed' ? c.danger : c.textMuted;
        const soft = t.mark === 'met' ? c.brandSoft : t.mark === 'missed' ? c.dangerSoft : c.surfaceAlt;
        return (
          <View key={t.label} style={[styles.tile, { backgroundColor: c.surface }]} accessible accessibilityLabel={`${t.label}: ${MARK[t.mark].text}, ${t.value}`}>
            {/* Stacked, not side by side: three tiles across a narrow phone leave little width each. */}
            <View style={[styles.mark, { backgroundColor: soft }]}>
              <Ionicons name={MARK[t.mark].icon} size={18} color={color} />
            </View>
            <T v="label" numberOfLines={1}>
              {t.label}
            </T>
            <T v="caption" numberOfLines={1} style={{ color }}>
              {MARK[t.mark].text}
            </T>
            <T v="caption" color="textMuted" num numberOfLines={2}>
              {t.value}
            </T>
          </View>
        );
      })}
    </View>
  );
}

/** One meal of the day (breakfast, lunch…) with every food logged in it. Nothing in it can be tapped. */
const MealBlock = React.memo(function MealBlock({ label, icon, meals }: { label: string; icon: Icon; meals: Meal[] }) {
  const { c } = useTheme();
  const kcal = meals.reduce((s, m) => s + m.totals.caloriesKcal, 0);
  const protein = meals.reduce((s, m) => s + m.totals.proteinG, 0);

  return (
    <Card padded={false}>
      <View style={styles.mealHead}>
        <Ionicons name={icon} size={20} color={c.brand} />
        <T v="strong" style={{ flex: 1 }}>
          {label}
        </T>
        <T v="label" color="textMuted" num>
          {fmt(kcal)} kcal · {fmt(protein)} g protein
        </T>
      </View>

      {meals.map(meal => (
        <View key={meal.id} style={[styles.meal, { borderTopColor: c.border }]}>
          <T v="caption" color="textFaint" num>
            {[clock(meal.loggedAt), HOW_LOGGED[meal.inputMethod], meal.items.length > 0 ? meal.title : null].filter(Boolean).join(' · ')}
          </T>
          {meal.items.length === 0 ? (
            // A meal saved without its foods still has a title and its totals.
            <View style={styles.item}>
              <T style={{ flex: 1 }} numberOfLines={2}>
                {meal.title || 'Meal'}
              </T>
              <T v="small" color="textMuted" num>
                {fmt(meal.totals.caloriesKcal)} kcal
              </T>
            </View>
          ) : (
            meal.items.map((item, i) => (
              <View key={item.id ?? i} style={styles.item}>
                <View style={{ flex: 1 }}>
                  <T numberOfLines={2}>{item.name}</T>
                  <T v="caption" color="textMuted" num>
                    {item.quantity} {item.unit}
                    {item.grams ? ` · ${fmt(item.grams)} g` : ''} · {fmt(item.proteinG)} g protein
                  </T>
                </View>
                <T v="small" color="textMuted" num>
                  {fmt(item.caloriesKcal)} kcal
                </T>
              </View>
            ))
          )}
        </View>
      ))}
    </Card>
  );
});

const styles = StyleSheet.create({
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  heading: { marginTop: 8 },
  reportToggle: { paddingVertical: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, gap: 2, padding: 12, borderRadius: radius.md },
  mark: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  activity: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  nutrient: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 },
  nutrientGoal: { minWidth: 78, textAlign: 'right' },
  mealHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 16 },
  meal: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 6, borderTopWidth: StyleSheet.hairlineWidth },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
});
