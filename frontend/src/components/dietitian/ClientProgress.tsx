import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { ClientOverview } from '@/api/dietitianTypes';
import { Button } from '@/components/Button';
import { BarChart, LineChart } from '@/components/Charts';
import { T } from '@/components/T';
import { Card, Empty } from '@/components/ui';
import { shortDate } from '@/lib/dates';
import { GOAL_TYPES } from '@/lib/meals';
import { fmt, formatWeight, kgToDisplay, weightUnit } from '@/lib/units';
import { type ColorName, radius, useTheme } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

/** "1 day", "4 days". */
const inDays = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * The Progress tab of a client's page: the last 30 days in numbers, their weight and the goal
 * they are on, which the dietitian can change. The week against the week before and the basics
 * of their profile are on the Overview.
 */
export const ClientProgress = React.memo(function ClientProgress({
  overview,
  name,
  onEditGoal,
}: {
  overview: ClientOverview;
  /** The client's first name, for the wording. */
  name: string;
  /** Opens the goal to change it; the page keeps the sheet, as the top of the page opens it too. */
  onEditGoal: () => void;
}) {
  const { c } = useTheme();
  const { profile, goal, weights, progress } = overview;
  const units = profile.unitSystem;
  const s = progress.summary;

  const latest = weights.length > 0 ? weights[weights.length - 1] : null;
  const first = weights.length > 0 ? weights[0] : null;
  const change = latest && first && weights.length > 1 ? latest.weightKg - first.weightKg : null;
  const toGo = latest && goal?.targetWeightKg != null ? goal.targetWeightKg - latest.weightKg : null;
  const goalMeta = goal ? GOAL_TYPES.find(g => g.value === goal.goalType) : undefined;

  const met: { label: string; days: number; color: ColorName }[] = [
    { label: 'Calories', days: s.daysCaloriesMet, color: 'calories' },
    { label: 'Protein', days: s.daysProteinMet, color: 'protein' },
    { label: 'Water', days: s.daysWaterMet, color: 'carbs' },
  ];

  return (
    <>
      <T v="h2">Last {s.days} days</T>
      <View style={styles.tiles}>
        <Stat icon="create-outline" value={String(s.daysLogged)} unit={`of ${s.days}`} label="Days logged" />
        <Stat icon="flame-outline" value={fmt(s.averageCaloriesKcal)} unit="kcal" label="Average a day" />
      </View>
      <View style={styles.tiles}>
        <Stat icon="trophy-outline" value={String(s.daysGoalMet)} unit={s.daysGoalMet === 1 ? 'day' : 'days'} label="All goals met" />
        <Stat icon="calendar-outline" value={String(s.loggingStreak.current)} unit={`best ${s.loggingStreak.best}`} label="Logging streak" />
      </View>

      <Card style={{ gap: 14 }}>
        <T v="caption" color="textMuted">
          Days each goal was met
        </T>
        {met.map(m => (
          <View key={m.label} style={styles.metRow} accessible accessibilityLabel={`${m.label}: met on ${m.days} of ${inDays(s.days)}`}>
            <T v="small" style={styles.metLabel}>
              {m.label}
            </T>
            <View style={[styles.track, { backgroundColor: c.track }]}>
              <View style={[styles.fill, { width: `${s.days > 0 ? Math.min(100, Math.round((m.days / s.days) * 100)) : 0}%`, backgroundColor: c[m.color] }]} />
            </View>
            <T v="label" num style={styles.metValue}>
              {m.days}/{s.days}
            </T>
          </View>
        ))}
      </Card>

      {s.daysLogged > 0 && (
        <Card style={{ gap: 14 }}>
          <View style={styles.chartHead}>
            <T v="caption" color="textMuted" style={{ flex: 1 }}>
              Calories, day by day
            </T>
            {goal && (
              <T v="caption" color="textFaint" num>
                Dashed line: goal of {fmt(goal.caloriesKcal)} kcal
              </T>
            )}
          </View>
          <BarChart values={progress.days.map(d => d.caloriesKcal)} labels={progress.days.map(d => shortDate(d.date))} target={goal?.caloriesKcal} color={c.calories} />
        </Card>
      )}

      <T v="h2" style={styles.heading}>
        Weight
      </T>
      <Card style={{ gap: 16 }}>
        {!latest || !first ? (
          <Empty icon="scale-outline" title="No weight logged yet" hint={`${name}'s weigh-ins of the last 90 days appear here.`} />
        ) : (
          <>
            <View style={styles.weightHead}>
              <View>
                <T v="caption" color="textMuted">
                  Latest · {shortDate(latest.loggedOn)}
                </T>
                <T v="title" num>
                  {kgToDisplay(latest.weightKg, units)}
                  <T v="small" color="textMuted">
                    {' '}
                    {weightUnit(units)}
                  </T>
                </T>
              </View>
              {change !== null && (
                <View style={{ alignItems: 'flex-end' }}>
                  <T v="caption" color="textMuted" num>
                    {formatWeight(first.weightKg, units)} → {formatWeight(latest.weightKg, units)}
                  </T>
                  <T v="h2" num color="textMuted">
                    {change > 0 ? '+' : change < 0 ? '−' : ''}
                    {Math.abs(kgToDisplay(change, units))} {weightUnit(units)}
                  </T>
                </View>
              )}
            </View>
            <LineChart values={weights.map(w => kgToDisplay(w.weightKg, units))} labels={weights.map(w => shortDate(w.loggedOn))} color={c.brand} />
            {toGo !== null && goal?.targetWeightKg != null && (
              <T v="small" color="textMuted" num>
                Target {formatWeight(goal.targetWeightKg, units)}
                {Math.abs(toGo) < 0.05 ? ' · reached' : ` · ${Math.abs(kgToDisplay(toGo, units))} ${weightUnit(units)} to ${toGo < 0 ? 'lose' : 'gain'}`}
              </T>
            )}
          </>
        )}
      </Card>

      <View style={[styles.sectionHead, styles.heading]}>
        <T v="h2" style={{ flex: 1 }}>
          Goal
        </T>
        <Button title={goal ? 'Edit goal' : 'Set a goal'} small variant="secondary" icon="create-outline" onPress={onEditGoal} />
      </View>
      <Card style={{ gap: 14 }}>
        {!goal ? (
          <T color="textMuted">{name} has no goal yet. Set one and the daily targets appear in their app at once.</T>
        ) : (
          <>
            <View style={styles.goalHead}>
              <View style={[styles.goalIcon, { backgroundColor: c.brandSoft }]}>
                <Ionicons name={goalMeta?.icon ?? 'flag'} size={20} color={c.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <T v="strong">{goalMeta?.label ?? 'Goal'}</T>
                <T v="caption" color="textMuted">
                  Since {shortDate(goal.effectiveFrom)} · {goal.isCustom ? 'numbers set by hand' : 'recommended numbers'}
                </T>
              </View>
            </View>
            <View style={styles.goalNumbers}>
              <GoalNumber value={fmt(goal.caloriesKcal)} label="kcal a day" />
              <GoalNumber value={`${fmt(goal.proteinG)} g`} label="protein" />
              <GoalNumber value={goal.targetWeightKg != null ? formatWeight(goal.targetWeightKg, units) : '–'} label="target weight" />
            </View>
            <T v="caption" color="textMuted" num>
              Carbs {fmt(goal.carbsG)} g · Fat {fmt(goal.fatG)} g
              {goal.fiberG != null ? ` · Fibre ${fmt(goal.fiberG)} g` : ''}
              {goal.weeklyPaceKg != null && goal.goalType !== 'maintain' && goal.goalType !== 'bulk' ? ` · about ${goal.weeklyPaceKg} kg a week` : ''}
            </T>
          </>
        )}
      </Card>
    </>
  );
});

/** One number of the 30 days, as a tile: two sit side by side. */
function Stat({ icon, value, unit, label }: { icon: Icon; value: string; unit: string; label: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: c.surface }]} accessible accessibilityLabel={`${label}: ${value} ${unit}`}>
      <View style={[styles.tileIcon, { backgroundColor: c.brandSoft }]}>
        <Ionicons name={icon} size={18} color={c.brand} />
      </View>
      <T v="title" num>
        {value}
        <T v="small" color="textMuted" num>
          {' '}
          {unit}
        </T>
      </T>
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

function GoalNumber({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T v="h2" num numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
        {value}
      </T>
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: 8 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, gap: 2, padding: 16, borderRadius: radius.md },
  tileIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  metRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  metLabel: { width: 64 },
  metValue: { width: 44, textAlign: 'right' },
  track: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5 },
  chartHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  weightHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  sectionHead: { flexDirection: 'row', alignItems: 'center' },
  goalHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  goalIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  goalNumbers: { flexDirection: 'row', gap: 12 },
});
