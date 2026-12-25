import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { DayDashboard } from '@/api/types';
import { tap } from '@/components/Button';
import { DayStrip } from '@/components/DayStrip';
import { FastingCard } from '@/components/FastingCard';
import { DiaryTrends } from '@/components/DiaryTrends';
import { MealSection } from '@/components/DayParts';
import { PageTitle, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Bar, Card, ErrorState, Loading } from '@/components/ui';
import { useDay, useWaterActions } from '@/hooks/queries';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { addDays, dayLabel, today } from '@/lib/dates';
import { dayInsight, INSIGHT_TINT } from '@/lib/dayInsight';
import { formatMinutes } from '@/lib/exercise';
import { MEAL_SHARE, MEAL_TYPES, METRICS } from '@/lib/meals';
import { playGulp, useGulpReady } from '@/lib/sounds';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';

/** What this tab shows, so that it is brought up to date when it is come back to. */
const DIARY_SHOWS = ['dashboard', 'goals'];
const GLASS_ML = 250;
const MACROS = ['protein', 'carbs', 'fat'] as const;

// The diary looks back over a day: how it added up, the one thing worth knowing about it, and
// what was eaten when. Today's quick actions live on the Today tab; this page reads, mostly.

export default function Diary() {
  const { c } = useTheme();
  const [date, setDate] = useState(today());
  const day = useDay(date);
  useRefreshOnFocus(DIARY_SHOWS);
  const isToday = date === today();

  const arrow = (dir: 1 | -1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dir > 0 ? 'Next day' : 'Previous day'}
      hitSlop={10}
      disabled={dir > 0 && isToday}
      onPress={() => {
        tap();
        setDate(addDays(date, dir));
      }}
      style={[styles.arrow, { backgroundColor: c.surface, opacity: dir > 0 && isToday ? 0.35 : 1 }]}
    >
      <Ionicons name={dir > 0 ? 'chevron-forward' : 'chevron-back'} size={18} color={c.text} />
    </Pressable>
  );

  return (
    <Screen edges={['left', 'right']} onRefresh={() => day.refetch()} refreshing={day.isRefetching}>
      <PageTitle
        title="Diary"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Streak calendar"
            hitSlop={10}
            onPress={() => {
              tap();
              router.push('/streak');
            }}
            style={[styles.arrow, { backgroundColor: c.surface }]}
          >
            <Ionicons name="calendar-outline" size={18} color={c.brand} />
          </Pressable>
        }
      />
      <View style={styles.dateBar}>
        {arrow(-1)}
        <Pressable onPress={() => setDate(today())} accessibilityLabel="Go to today" style={{ flex: 1 }}>
          <T v="h2" center>
            {dayLabel(date)}
          </T>
        </Pressable>
        {arrow(1)}
      </View>
      {/* The last week at a glance; the arrows above go further back. */}
      <DayStrip date={date} onPick={setDate} />
      {/* The week as charts, straight under its days; a bar opens its day below. */}
      <DiaryTrends date={date} onPickDay={setDate} />
      <ReportLink date={date} isToday={isToday} />

      {day.isPending ? (
        <Loading shape="cards" />
      ) : day.isError ? (
        <ErrorState error={day.error} onRetry={() => day.refetch()} />
      ) : (
        <>
          <DaySum day={day.data} isToday={isToday} />

          {/* The day's fast; on a day with nothing eaten, the way to mark it as one. */}
          {(day.data.fast || (isToday && day.data.activeFast) || day.data.meals.length === 0) && (
            <FastingCard date={date} fast={day.data.fast} activeFast={day.data.activeFast} ate={day.data.meals.length > 0} />
          )}

          {MEAL_TYPES.map(m => (
            <MealSection
              key={m.value}
              mealType={m.value}
              date={date}
              meals={day.data.meals.filter(meal => meal.mealType === m.value)}
              budget={day.data.targets ? Math.round(day.data.targets.caloriesKcal * MEAL_SHARE[m.value]) : undefined}
            />
          ))}

          <WaterAndActivity day={day.data} date={date} />

          {day.data.meals.length > 0 && <Nutrition day={day.data} />}

        </>
      )}
    </Screen>
  );
}

/** The way into the chosen day's report: how it went, what was eaten, and what to try next. */
function ReportLink({ date, isToday }: { date: string; isToday: boolean }) {
  const { c } = useTheme();
  return (
    <Card
      onPress={() => {
        tap();
        router.push({ pathname: '/report', params: { date } });
      }}
      style={[styles.report, { backgroundColor: c.brandSoft }]}
    >
      <View style={[styles.reportIcon, { backgroundColor: c.brand }]}>
        <Ionicons name="document-text" size={22} color={c.onBrand} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="strong">{isToday ? "Today's report" : `Report for ${dayLabel(date)}`}</T>
        <T v="small" color="textMuted">
          How the day went, with tips, ready to share
        </T>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.brand} />
    </Card>
  );
}

/** Goal − food + burned = left, how full the day is, and the one thing worth knowing about it. */
function DaySum({ day, isToday }: { day: DayDashboard; isToday: boolean }) {
  const { c } = useTheme();
  const goal = day.targets?.caloriesKcal ?? null;
  const burned = day.exercise?.burnedKcal ?? 0;
  const eaten = day.totals.caloriesKcal;
  const left = day.remaining?.caloriesKcal ?? null;
  const insight = dayInsight(day, isToday);

  return (
    <Card style={styles.sum}>
      <T v="label" color="textMuted">
        {isToday ? 'Calories left today' : 'Calories for the day'}
      </T>
      <View style={styles.equation}>
        <Term label="Goal" value={goal !== null ? fmt(goal) : '–'} />
        <Sign>−</Sign>
        <Term label="Food" value={fmt(eaten)} />
        <Sign>+</Sign>
        <Term label="Burned" value={fmt(burned)} />
        <Sign>=</Sign>
        <Term label="Left" value={left !== null ? fmt(left) : '–'} color={left !== null && left < 0 ? 'danger' : 'brand'} />
      </View>
      {goal !== null && <Bar value={eaten} max={goal + burned} color={c.calories} overColor={c.danger} height={8} />}

      {insight && (
        <View style={[styles.insight, { backgroundColor: c[INSIGHT_TINT[insight.tone]] }]}>
          <T style={styles.insightEmoji}>{insight.emoji}</T>
          <T v="small" style={{ flex: 1 }}>
            {insight.text}
          </T>
        </View>
      )}
    </Card>
  );
}

function Term({ label, value, color = 'text' }: { label: string; value: string; color?: 'text' | 'brand' | 'danger' }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <T v="h2" num color={color}>
        {value}
      </T>
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

function Sign({ children }: { children: string }) {
  return (
    <T v="h2" color="textFaint">
      {children}
    </T>
  );
}

/** Water and exercise share one card: a row each, water with a glass to add in one tap. */
function WaterAndActivity({ day, date }: { day: DayDashboard; date: string }) {
  const { c } = useTheme();
  const { add } = useWaterActions();
  useGulpReady();
  const water = day.water;
  const ex = day.exercise;
  const activity = [ex?.minutes ? formatMinutes(ex.minutes) : null, ex?.steps ? `${fmt(ex.steps)} steps` : null].filter(Boolean).join(' · ');

  return (
    <Card padded={false}>
      {water && (
        // Two buttons side by side, not one inside the other: the row opens water, the pill adds a glass.
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open water"
            onPress={() => router.push({ pathname: '/water', params: { date } })}
            style={({ pressed }) => [styles.rowLink, pressed && { opacity: 0.6 }]}
          >
            <View style={[styles.rowIcon, { backgroundColor: c.surfaceAlt }]}>
              <Ionicons name="water" size={18} color={c.carbs} />
            </View>
            <View style={styles.rowBody}>
              <View style={styles.rowHead}>
                <T v="strong" style={styles.rowTitle}>
                  Water
                </T>
                <T v="label" color="textMuted" num>
                  {fmt(water.totalMl)} / {fmt(water.goalMl)} ml
                </T>
              </View>
              <Bar value={water.totalMl} max={water.goalMl} color={c.carbs} />
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Add a ${GLASS_ML} millilitre glass of water`}
            hitSlop={8}
            // The gulp is heard as the button is touched, not when the finger lifts.
            onPressIn={playGulp}
            onPress={() => {
              tap();
              add.mutate({ amountMl: GLASS_ML, logDate: date }, { onError: () => toast("That water couldn't be saved") });
            }}
            style={({ pressed }) => [styles.glass, { backgroundColor: c.surfaceAlt, opacity: pressed ? 0.6 : 1 }]}
          >
            <Ionicons name="add" size={16} color={c.carbs} />
            <T v="caption" num style={{ color: c.carbs }}>
              {GLASS_ML}
            </T>
          </Pressable>
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open activity"
        onPress={() => router.push({ pathname: '/exercise', params: { date } })}
        style={({ pressed }) => [styles.row, water && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
      >
        <View style={[styles.rowIcon, { backgroundColor: c.surfaceAlt }]}>
          <Ionicons name="flame" size={18} color={c.fire} />
        </View>
        <View style={styles.rowBody}>
          <View style={styles.rowHead}>
            <T v="strong" style={styles.rowTitle}>
              Activity
            </T>
            <T v="label" color="textMuted" num>
              {fmt(ex?.burnedKcal ?? 0)} kcal burned
            </T>
          </View>
          <T v="caption" color="textFaint">
            {activity || 'Nothing added yet'}
          </T>
        </View>
        <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
      </Pressable>
    </Card>
  );
}

/**
 * Where the day's calories came from, then each nutrient against its goal. The three that
 * matter most show; sugar, fibre and sodium wait behind "See more".
 */
function Nutrition({ day }: { day: DayDashboard }) {
  const { c } = useTheme();
  const [more, setMore] = useState(false);
  const split = day.macroSplit;
  const shown = METRICS.filter(m => m.key !== 'caloriesKcal' && (more || ['proteinG', 'carbsG', 'fatG'].includes(m.key)));
  // Sugar and sodium are limits: going past them is the problem, not falling short.
  const limits = ['sugarG', 'sodiumMg'];

  return (
    <>
      <T v="h2" style={{ marginTop: 8 }}>
        Nutrition
      </T>
      <Card style={styles.nutrition}>
        {split && (
          <View style={{ gap: 8 }}>
            <T v="caption" color="textMuted">
              Where your calories came from
            </T>
            <View style={styles.splitBar}>
              {MACROS.map(k => (
                <View key={k} style={{ flex: Math.max(split[k].kcal, 0.001), backgroundColor: c[k] }} />
              ))}
            </View>
            <View style={styles.splitLegend}>
              {MACROS.map(k => (
                <View key={k} style={styles.legendItem}>
                  <View style={[styles.dot, { backgroundColor: c[k] }]} />
                  <T v="caption" color="textMuted" style={{ textTransform: 'capitalize' }}>
                    {k}
                  </T>
                  <T v="caption" num>
                    {split[k].percent}%
                  </T>
                </View>
              ))}
            </View>
          </View>
        )}

        {shown.map(m => {
          const value = day.totals[m.key] ?? 0;
          const target = day.targets?.[m.key] ?? null;
          const isLimit = limits.includes(m.key);
          return (
            <View key={m.value} style={{ gap: 6 }}>
              <View style={styles.rowHead}>
                <T v="label">{m.label}</T>
                <T v="caption" color="textMuted" num>
                  <T v="caption" num color={isLimit && target !== null && value > target ? 'danger' : 'text'}>
                    {fmt(value)}
                  </T>
                  {target !== null ? ` / ${fmt(target)} ${m.unit}${isLimit ? ' max' : ''}` : ` ${m.unit}`}
                </T>
              </View>
              <Bar value={value} max={target ?? value} color={c[m.color]} overColor={isLimit ? c.danger : undefined} />
            </View>
          );
        })}

        <Pressable
          accessibilityRole="button"
          onPress={() => setMore(v => !v)}
          hitSlop={8}
          style={({ pressed }) => [styles.more, pressed && { opacity: 0.6 }]}
        >
          <T v="label" color="brand">
            {more ? 'Show less' : 'Sugar, fibre and sodium'}
          </T>
          <Ionicons name={more ? 'chevron-up' : 'chevron-down'} size={14} color={c.brand} />
        </Pressable>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  arrow: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  report: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  reportIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sum: { gap: 14 },
  equation: { flexDirection: 'row', alignItems: 'center' },
  insight: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14 },
  insightEmoji: { fontSize: 20, lineHeight: 26 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  rowLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, gap: 6 },
  // The room left by the figure beside it, not the width of its own letters: Android can measure bold text a little short and then break it ("Activit" / "y").
  rowTitle: { flex: 1 },
  rowHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  glass: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 10, height: 32, borderRadius: 16 },
  nutrition: { gap: 16 },
  splitBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  splitLegend: { flexDirection: 'row', justifyContent: 'space-between' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
});
