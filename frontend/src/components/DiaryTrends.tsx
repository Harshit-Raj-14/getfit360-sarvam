import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { GoalProgress, ProgressDay } from '@/api/types';
import { useAuth, useUnits } from '@/auth/AuthContext';
import { Button, tap } from '@/components/Button';
import { LineChart, type WeekBar, WeekChart, type WeekChartKind } from '@/components/Charts';
import { T } from '@/components/T';
import { Bar, Card, ErrorState, Loading } from '@/components/ui';
import { useAllTrends, useGoalProgress, useWeights } from '@/hooks/queries';
import { type BmiBand, bodyMass } from '@/lib/bodyMass';
import { countryOf, guessCountry } from '@/lib/countries';
import { addDays, ageMonthsOn, ageOn, fromYmd, shortDate, today } from '@/lib/dates';
import { fmt, kgToDisplay, weightUnit } from '@/lib/units';
import { type ColorName, radius, useTheme } from '@/theme';

// The week behind the day: one chart at a time, picked from a row of chips, each with a line
// saying what it shows. Tapping a bar opens that day in the diary above.

type Tab = 'calories' | 'nutrients' | 'burned' | 'water' | 'weight';

const TABS: { value: Tab; label: string }[] = [
  { value: 'calories', label: 'Calories' },
  { value: 'nutrients', label: 'Nutrients' },
  { value: 'burned', label: 'Burned' },
  { value: 'water', label: 'Water' },
  { value: 'weight', label: 'Weight · BMI' },
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS = 7;
/** Fewer logged days than this and a pattern would be guesswork. */
const ENOUGH_DAYS = 3;

const weekday = (ymd: string) => WEEKDAYS[fromYmd(ymd).getDay()];
/** A full or nirjala fast kept: a day with no food, not judged on calories. One given up with a meal is judged as usual. */
const noFood = (day: ProgressDay | undefined) => (day?.fast?.kind === 'full' || day?.fast?.kind === 'nirjala') && !day.caloriesKcal;
/** Words in a list, as they are said: "Sat, Wed and Thu". */
const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** The tabs drawn day by day, which can be bars or a line. */
const CHARTABLE: Tab[] = ['calories', 'burned', 'water'];
const KIND_KEY = 'af.diary.chartKind.v1';

/** Bars or a line, as last picked on this phone. Bars until something else is read back. */
function useChartKind(): [WeekChartKind, (kind: WeekChartKind) => void] {
  const [kind, setKind] = useState<WeekChartKind>('bar');
  useEffect(() => {
    AsyncStorage.getItem(KIND_KEY)
      .then(saved => {
        if (saved === 'bar' || saved === 'line') setKind(saved);
      })
      .catch(() => {});
  }, []);
  const choose = (next: WeekChartKind) => {
    setKind(next);
    AsyncStorage.setItem(KIND_KEY, next).catch(() => {});
  };
  return [kind, choose];
}

export function DiaryTrends({ date, onPickDay }: { date: string; onPickDay: (date: string) => void }) {
  const { c } = useTheme();
  const [tab, setTab] = useState<Tab>('calories');
  const [kind, setKind] = useChartKind();
  const now = today();
  // The same seven days as the strip at the top: this week, or a week centred on an older day.
  const centred = addDays(date, 3);
  const end = date >= addDays(now, 1 - DAYS) || centred > now ? now : centred;
  const from = addDays(end, 1 - DAYS);
  const progress = useGoalProgress(from, end);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(from, i));

  return (
    <>
      <View style={styles.head}>
        <T v="h2" numberOfLines={1} style={styles.title}>
          Your week
        </T>
        {CHARTABLE.includes(tab) && <KindToggle kind={kind} onChange={setKind} />}
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => router.push('/progress')} style={styles.more}>
          <T v="label" color="textMuted">
            More
          </T>
          <Ionicons name="chevron-forward" size={14} color={c.textMuted} />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chips}>
        {TABS.map(t => {
          const active = t.value === tab;
          return (
            <Pressable
              key={t.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                tap();
                setTab(t.value);
              }}
              style={[styles.chip, { backgroundColor: active ? c.brandSoft : c.surface, borderColor: active ? c.brand : c.border }]}
            >
              <T v="label" color={active ? 'brand' : 'textMuted'}>
                {t.label}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>

      <Card style={styles.card}>
        {tab === 'weight' ? (
          <WeightView />
        ) : progress.isPending ? (
          <Loading shape="chart" />
        ) : progress.isError ? (
          <ErrorState error={progress.error} onRetry={() => progress.refetch()} />
        ) : tab === 'calories' ? (
          <CaloriesView week={progress.data} days={days} date={date} kind={kind} isThisWeek={end === now} onPickDay={onPickDay} />
        ) : tab === 'nutrients' ? (
          <NutrientsView />
        ) : tab === 'burned' ? (
          <BurnedView week={progress.data} days={days} date={date} kind={kind} onPickDay={onPickDay} />
        ) : (
          <WaterView week={progress.data} days={days} date={date} kind={kind} onPickDay={onPickDay} />
        )}
      </Card>
    </>
  );
}

// ── Pieces every view shares ──

/** Two small buttons, bars or a line, for the charts drawn day by day. */
function KindToggle({ kind, onChange }: { kind: WeekChartKind; onChange: (kind: WeekChartKind) => void }) {
  const { c } = useTheme();
  const options: { value: WeekChartKind; icon: 'bar-chart' | 'trending-up'; label: string }[] = [
    { value: 'bar', icon: 'bar-chart', label: 'Show as bars' },
    { value: 'line', icon: 'trending-up', label: 'Show as a line' },
  ];
  return (
    <View style={[styles.toggle, { backgroundColor: c.surface, borderColor: c.border }]}>
      {options.map(o => {
        const on = o.value === kind;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            hitSlop={4}
            onPress={() => {
              if (on) return;
              tap();
              onChange(o.value);
            }}
            style={[styles.toggleButton, on && { backgroundColor: c.brandSoft }]}
          >
            <Ionicons name={o.icon} size={15} color={on ? c.brand : c.textFaint} />
          </Pressable>
        );
      })}
    </View>
  );
}

function Headline({ label, value, unit, side }: { label: string; value: string; unit: string; side?: string }) {
  return (
    <View style={styles.headline}>
      <View>
        <T v="caption" color="textMuted">
          {label}
        </T>
        <T v="title" num>
          {value}
          <T v="small" color="textMuted">
            {' '}
            {unit}
          </T>
        </T>
      </View>
      {side && (
        <T v="caption" color="textMuted" num>
          {side}
        </T>
      )}
    </View>
  );
}

type Tone = 'good' | 'nudge' | 'info';
const TIP_TINT: Record<Tone, ColorName> = { good: 'brandSoft', nudge: 'gradeCSoft', info: 'surfaceAlt' };

/** The one line under a chart that says what it means. */
function Tip({ emoji, tone, children }: { emoji: string; tone: Tone; children: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.tip, { backgroundColor: c[TIP_TINT[tone]] }]}>
      <T style={styles.tipEmoji}>{emoji}</T>
      <T v="small" style={{ flex: 1 }}>
        {children}
      </T>
    </View>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <View style={styles.legend}>
      {items.map(i => (
        <View key={i.label} style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: i.color }]} />
          <T v="caption" color="textMuted">
            {i.label}
          </T>
        </View>
      ))}
    </View>
  );
}

interface WeekProps {
  kind: WeekChartKind;
  week: GoalProgress;
  days: string[];
  date: string;
  onPickDay: (date: string) => void;
}

const dayMap = (week: GoalProgress) => new Map<string, ProgressDay>(week.days.map(d => [d.date, d]));

/** The day with the most of something, for a line like "Saturday was your biggest day". */
function topDay(days: string[], value: (ymd: string) => number) {
  let best: string | null = null;
  for (const d of days) if (value(d) > 0 && (best === null || value(d) > value(best))) best = d;
  return best;
}

// ── Calories ──

function CaloriesView({ week, days, date, kind, isThisWeek, onPickDay }: WeekProps & { isThisWeek: boolean }) {
  const { c } = useTheme();
  // Protein, carbs and fat per day come from the trends, which always end today.
  const trends = useAllTrends('7d');
  const byDate = dayMap(week);
  const kcal = (d: string) => byDate.get(d)?.caloriesKcal ?? 0;
  const target = [...week.days].reverse().find(d => d.caloriesTarget)?.caloriesTarget ?? null;
  const seriesValue = (metric: 'protein' | 'carbs' | 'fat', d: string) =>
    trends.data?.metrics[metric].series.find(p => p.date === d)?.value ?? 0;
  // A line draws each day's total, so only bars split it into protein, carbs and fat.
  const stacked = kind === 'bar' && isThisWeek && !!trends.data;

  const bars: WeekBar[] = days.map(d => {
    const total = kcal(d);
    const parts = { protein: seriesValue('protein', d) * 4, carbs: seriesValue('carbs', d) * 4, fat: seriesValue('fat', d) * 9 };
    const sum = parts.protein + parts.carbs + parts.fat;
    // Each day is split by where its calories came from, scaled so the bar still totals the day.
    const segments =
      stacked && sum > 0
        ? (['protein', 'carbs', 'fat'] as const).map(k => ({ value: (parts[k] / sum) * total, color: c[k] }))
        : [{ value: total, color: c.calories }];
    // A day without food (a full or nirjala fast) has no bar, as a day not logged has none.
    return { key: d, label: weekday(d), segments, missing: !byDate.get(d)?.logged || noFood(byDate.get(d)) };
  });

  const s = week.summary;
  const biggest = topDay(days, kcal);
  // Which days the count is out of: only the days with food logged, named, so "3 of 5" is not read as of the week.
  // A day's fast without food is counted apart: there was no target to meet.
  const logged = days.filter(d => byDate.get(d)?.logged && !noFood(byDate.get(d)));
  const fasted = days.filter(d => noFood(byDate.get(d)));
  const outOf = logged.length === DAYS ? `all ${DAYS} days` : `the ${logged.length} days you logged (${listed(logged.map(weekday))})`;
  const fastNote = fasted.length ? ` ${fasted.length === 1 ? `${weekday(fasted[0])} was a fast day` : `${listed(fasted.map(weekday))} were fast days`}.` : '';
  const onTarget = `On target ${s.daysCaloriesMet} of ${outOf}.${fastNote}`;
  const tip =
    logged.length < ENOUGH_DAYS
      ? { emoji: '🌱', tone: 'info' as const, text: 'Log a few more days to see your eating pattern clearly.' }
      : s.daysCaloriesMet >= logged.length - 1
        ? { emoji: '🎯', tone: 'good' as const, text: `${onTarget} Keep it going.` }
        : {
            emoji: '📊',
            tone: 'nudge' as const,
            text: `${onTarget}${biggest ? ` ${weekday(biggest)} was your biggest day, at ${fmt(kcal(biggest))} kcal.` : ''}`,
          };

  return (
    <>
      <Headline label="Daily average" value={fmt(s.averageCaloriesKcal)} unit="kcal" side={target ? `Goal ${fmt(target)} kcal` : undefined} />
      <WeekChart bars={bars} kind={kind} lineColor={c.calories} target={target} selected={date} onPick={onPickDay} />
      {stacked && (
        <Legend
          items={[
            { label: 'Protein', color: c.protein },
            { label: 'Carbs', color: c.carbs },
            { label: 'Fat', color: c.fat },
          ]}
        />
      )}
      <Tip emoji={tip.emoji} tone={tip.tone}>
        {tip.text}
      </Tip>
    </>
  );
}

// ── Nutrients: the week's daily averages against their goals ──

const NUTRIENTS = [
  { metric: 'protein', label: 'Protein', unit: 'g', color: 'protein', limit: false },
  { metric: 'carbs', label: 'Carbs', unit: 'g', color: 'carbs', limit: false },
  { metric: 'fat', label: 'Fat', unit: 'g', color: 'fat', limit: false },
  { metric: 'fiber', label: 'Fibre', unit: 'g', color: 'fiber', limit: false },
  { metric: 'sugar', label: 'Sugar', unit: 'g', color: 'sugar', limit: true },
] as const;

function NutrientsView() {
  const { c } = useTheme();
  const trends = useAllTrends('7d');
  if (trends.isPending) return <Loading shape="chart" />;
  if (trends.isError) return <ErrorState error={trends.error} onRetry={() => trends.refetch()} />;

  const rows = NUTRIENTS.map(n => {
    const t = trends.data.metrics[n.metric];
    return { ...n, average: t.average, target: t.target };
  });
  const protein = rows[0];
  const fibre = rows[3];
  const sugar = rows[4];
  const tip =
    sugar.target && sugar.average > sugar.target
      ? { emoji: '🍬', tone: 'nudge' as const, text: `Sugar averaged ${fmt(sugar.average)} g a day, past its ${fmt(sugar.target)} g limit.` }
      : protein.target && protein.average < protein.target * 0.8
        ? { emoji: '💪', tone: 'nudge' as const, text: `Protein averaged ${fmt(protein.average)} g, ${fmt(protein.target - protein.average)} g a day under your goal.` }
        : fibre.target && fibre.average < fibre.target * 0.6
          ? { emoji: '🥗', tone: 'nudge' as const, text: 'Fibre is running low. Fruit, salad, dal or whole grains would lift it.' }
          : { emoji: '✅', tone: 'good' as const, text: 'A well-balanced week. Protein, fibre and sugar all look good.' };

  return (
    <>
      <View style={styles.headline}>
        <T v="caption" color="textMuted">
          Daily average
        </T>
        <T v="caption" color="textMuted">
          Last 7 days
        </T>
      </View>
      {rows.map(r => {
        const share = r.target ? Math.round((r.average / r.target) * 100) : null;
        const over = r.limit && r.target !== null && r.average > r.target;
        return (
          <View key={r.metric} style={{ gap: 6 }}>
            <View style={styles.rowHead}>
              <T v="label">{r.label}</T>
              <View style={styles.rowRight}>
                <T v="caption" color="textMuted" num>
                  <T v="caption" num color={over ? 'danger' : 'text'}>
                    {fmt(r.average)}
                  </T>
                  {r.target !== null ? ` / ${fmt(r.target)} ${r.unit}${r.limit ? ' max' : ''}` : ` ${r.unit}`}
                </T>
                {share !== null && (
                  <View style={[styles.pct, { backgroundColor: c.surfaceAlt }]}>
                    <T v="caption" num color={over ? 'danger' : 'textMuted'}>
                      {share}%
                    </T>
                  </View>
                )}
              </View>
            </View>
            <Bar value={r.average} max={r.target ?? r.average} color={c[r.color]} overColor={r.limit ? c.danger : undefined} />
          </View>
        );
      })}
      <Tip emoji={tip.emoji} tone={tip.tone}>
        {tip.text}
      </Tip>
    </>
  );
}

// ── Burned ──

function BurnedView({ week, days, date, kind, onPickDay }: WeekProps) {
  const { c } = useTheme();
  const byDate = dayMap(week);
  const burned = (d: string) => byDate.get(d)?.burnedKcal ?? 0;
  const total = days.reduce((s, d) => s + burned(d), 0);
  const active = days.filter(d => burned(d) > 0).length;
  const best = topDay(days, burned);
  const tip =
    total === 0
      ? { emoji: '🚶', tone: 'info' as const, text: 'No activity this week yet. A 20-minute walk burns around 100 kcal.' }
      : { emoji: '🔥', tone: 'good' as const, text: `Active on ${active} of ${DAYS} days.${best ? ` ${weekday(best)} was your best, at ${fmt(burned(best))} kcal.` : ''}` };

  return (
    <>
      <Headline label="Burned this week" value={fmt(total)} unit="kcal" side={`${fmt(total / DAYS)} kcal a day`} />
      <WeekChart
        bars={days.map(d => ({ key: d, label: weekday(d), segments: [{ value: burned(d), color: c.protein }] }))}
        kind={kind}
        lineColor={c.protein}
        selected={date}
        onPick={onPickDay}
      />
      <Tip emoji={tip.emoji} tone={tip.tone}>
        {tip.text}
      </Tip>
    </>
  );
}

// ── Water ──

function WaterView({ week, days, date, kind, onPickDay }: WeekProps) {
  const { c } = useTheme();
  const byDate = dayMap(week);
  const ml = (d: string) => byDate.get(d)?.waterMl ?? 0;
  const goal = week.waterGoalMl;
  // Today is left out while it is going: half a day's water would pull the average down.
  const now = today();
  const counted = days.some(d => d !== now) ? days.filter(d => d !== now) : days;
  const average = counted.reduce((s, d) => s + ml(d), 0) / counted.length;
  const met = week.summary.daysWaterMet;
  const tip =
    met >= 5
      ? { emoji: '💧', tone: 'good' as const, text: `Water goal reached on ${met} of ${DAYS} days. Well hydrated.` }
      : { emoji: '💧', tone: 'nudge' as const, text: `Water goal reached on ${met} of ${DAYS} days. A glass with every meal makes it easy.` };

  return (
    <>
      <Headline label="Daily average" value={fmt(average)} unit="ml" side={goal ? `Goal ${fmt(goal)} ml` : undefined} />
      <WeekChart
        bars={days.map(d => ({ key: d, label: weekday(d), segments: [{ value: ml(d), color: c.carbs }], missing: ml(d) === 0 }))}
        kind={kind}
        lineColor={c.carbs}
        target={goal}
        selected={date}
        onPick={onPickDay}
      />
      <Tip emoji={tip.emoji} tone={tip.tone}>
        {tip.text}
      </Tip>
    </>
  );
}

// ── Weight and BMI ──

const WEIGHT_DAYS = 30;

function WeightView() {
  const { c } = useTheme();
  const units = useUnits();
  const { profile } = useAuth();
  const weights = useWeights(addDays(today(), -WEIGHT_DAYS));
  if (weights.isPending) return <Loading shape="chart" />;
  if (weights.isError) return <ErrorState error={weights.error} onRetry={() => weights.refetch()} />;

  const logs = weights.data;
  if (logs.length === 0) {
    return (
      <View style={{ gap: 12, alignItems: 'center' }}>
        <T v="small" color="textMuted" center>
          Log your weight to see how it moves and where your BMI sits.
        </T>
        <Button title="Log weight" icon="scale-outline" variant="secondary" onPress={() => router.push('/weight')} />
      </View>
    );
  }

  const latest = logs[logs.length - 1].weightKg;
  const change = logs.length > 1 ? latest - logs[0].weightKg : 0;
  const unit = weightUnit(units);
  const age = profile?.dateOfBirth ? ageOn(profile.dateOfBirth) : null;
  const body =
    profile?.heightCm && age !== null
      ? bodyMass({
          weightKg: latest,
          heightCm: profile.heightCm,
          age,
          ageMonths: ageMonthsOn(profile.dateOfBirth!),
          sex: profile.sex,
          region: countryOf(guessCountry())?.region ?? null,
        })
      : null;

  const tip = !body
    ? null
    : body.minor && !body.growthChart
      ? { emoji: 'ℹ️', tone: 'info' as const, text: 'Under 18, BMI is read against growth charts for boys and girls, so no target weight is suggested.' }
      : body.minor && body.band === 'over'
        ? { emoji: '🌱', tone: 'nudge' as const, text: 'A little above the healthy range for your age. Holding your weight steady while you grow taller brings it back.' }
      : body.band === 'healthy'
        ? { emoji: '🎉', tone: 'good' as const, text: 'Your weight is in the healthy range for your height.' }
        : body.band === 'under'
          ? { emoji: '🍽️', tone: 'nudge' as const, text: `Gain ${fmt(kgToDisplay(body.minKg - latest, units), 1)} ${unit} to reach a healthy weight.` }
          : { emoji: '🎯', tone: 'nudge' as const, text: `Lose ${fmt(kgToDisplay(latest - body.maxKg, units), 1)} ${unit} to reach a healthy weight.` };

  return (
    <>
      <View style={styles.headline}>
        <View>
          <T v="caption" color="textMuted">
            Current
          </T>
          <View style={styles.weightRow}>
            <T v="title" num>
              {fmt(kgToDisplay(latest, units), 1)}
              <T v="small" color="textMuted">
                {' '}
                {unit}
              </T>
            </T>
            {logs.length > 1 && (
              <View style={[styles.change, { backgroundColor: c.surfaceAlt }]}>
                <Ionicons name={change < 0 ? 'arrow-down' : change > 0 ? 'arrow-up' : 'remove'} size={12} color={c.textMuted} />
                <T v="caption" num color="textMuted">
                  {fmt(Math.abs(kgToDisplay(change, units)), 1)}
                </T>
              </View>
            )}
          </View>
        </View>
        <T v="caption" color="textMuted">
          Last {WEIGHT_DAYS} days
        </T>
      </View>

      <LineChart
        values={logs.map(l => kgToDisplay(l.weightKg, units))}
        labels={logs.map(l => shortDate(l.loggedOn))}
        color={c.brand}
      />

      {body && <BmiScale bmi={body.bmi} band={body.band} minBmi={body.minBmi} maxBmi={body.maxBmi} obeseBmi={body.obeseBmi} />}
      {tip && (
        <Tip emoji={tip.emoji} tone={tip.tone}>
          {tip.text}
        </Tip>
      )}
    </>
  );
}

const BMI_FROM = 15;
/** Said the way the rest of the app says it: plainly, without clinical labels. */
const BAND_BADGE: Record<BmiBand, string> = { under: 'Below healthy', healthy: 'Healthy', over: 'Above healthy', obese: 'Well above healthy' };
const BMI_TO = 35;

/** BMI on a four-colour scale, with a marker where the user is. */
function BmiScale({ bmi, band, minBmi, maxBmi, obeseBmi }: { bmi: number; band: BmiBand; minBmi: number; maxBmi: number; obeseBmi: number }) {
  const { c } = useTheme();
  const at = (v: number) => (Math.min(BMI_TO, Math.max(BMI_FROM, v)) - BMI_FROM) / (BMI_TO - BMI_FROM);
  const bands = [
    { to: minBmi, color: c.carbs },
    { to: maxBmi, color: c.gradeA },
    { to: obeseBmi, color: c.gradeC },
    { to: BMI_TO, color: c.gradeE },
  ];
  const label = BAND_BADGE[band];
  const labelColor = { under: c.carbs, healthy: c.gradeA, over: c.gradeC, obese: c.gradeE }[band];

  return (
    <View style={{ gap: 8 }}>
      <View style={styles.bmiHead}>
        <T v="label" color="textMuted">
          BMI
        </T>
        <T v="h2" num>
          {bmi.toFixed(1)}
        </T>
        <View style={[styles.bmiBadge, { backgroundColor: labelColor }]}>
          <T v="caption" style={{ color: c.onGrade }}>
            {label}
          </T>
        </View>
      </View>
      <View>
        <View style={styles.bmiBar}>
          {bands.map((b, i) => {
            const start = i === 0 ? BMI_FROM : bands[i - 1].to;
            return <View key={i} style={{ flex: Math.max(0.01, b.to - start), backgroundColor: b.color }} />;
          })}
        </View>
        {/* The marker: a small triangle above the bar, pointing at the user's BMI. */}
        <View style={[styles.bmiMarker, { left: `${at(bmi) * 100}%`, borderTopColor: c.text }]} />
      </View>
      <View style={styles.bmiTicks}>
        {[minBmi, maxBmi, obeseBmi].map(v => (
          <T key={v} v="caption" color="textFaint" num style={[styles.bmiTick, { left: `${at(v) * 100}%` }]}>
            {v}
          </T>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  // The heading takes the row's spare width, so Android never measures it short and drops a word.
  title: { flex: 1 },
  more: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  toggle: { flexDirection: 'row', borderWidth: 1, borderRadius: radius.pill, padding: 2, gap: 2 },
  toggleButton: { width: 32, height: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  chipScroll: { marginHorizontal: -20, flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 20 },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  card: { gap: 14 },
  headline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14 },
  tipEmoji: { fontSize: 18, lineHeight: 24 },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pct: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, minWidth: 38, alignItems: 'center' },
  weightRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  bmiHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bmiBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  bmiBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2, marginTop: 8 },
  bmiMarker: {
    position: 'absolute',
    top: 0,
    marginLeft: -6,
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  bmiTicks: { height: 16 },
  bmiTick: { position: 'absolute', width: 40, marginLeft: -20, textAlign: 'center' },
});
