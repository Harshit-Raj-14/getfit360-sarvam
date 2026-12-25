import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Goal, GoalInput, GoalType, Nutrients } from '@/api/types';
import { useAuth, useUnits } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Choice, ErrorState, Field, InlineError, Loading, Segmented } from '@/components/ui';
import { useCalculateTargets, useCurrentGoal, useGoals, useSetGoal } from '@/hooks/queries';
import { ageOn, shortDate } from '@/lib/dates';
import { BULK_MIN_AGE, GOAL_TYPES, PACES } from '@/lib/meals';
import { toast } from '@/lib/toast';
import { displayToKg, fmt, kgToDisplay, parseNumber, weightUnit } from '@/lib/units';
import { useTheme } from '@/theme';
import { goBack } from '@/lib/nav';

const TARGET_FIELDS: { key: keyof Nutrients; label: string; unit: string }[] = [
  { key: 'caloriesKcal', label: 'Calories', unit: 'kcal' },
  { key: 'proteinG', label: 'Protein', unit: 'g' },
  { key: 'carbsG', label: 'Carbs', unit: 'g' },
  { key: 'fatG', label: 'Fat', unit: 'g' },
  { key: 'sugarG', label: 'Sugar limit', unit: 'g' },
  { key: 'fiberG', label: 'Fibre', unit: 'g' },
];

// The server's limits.
const MIN_WEIGHT_KG = 20;
const MAX_WEIGHT_KG = 400;
const MIN_CALORIES = 800;
const MAX_CALORIES = 10000;

type Targets = Record<keyof Nutrients, string>;

const toFields = (n: Partial<Nutrients>): Targets =>
  Object.fromEntries(
    (['caloriesKcal', 'proteinG', 'carbsG', 'fatG', 'sugarG', 'fiberG', 'sodiumMg'] as const).map(k => [
      k,
      n[k] != null ? String(Math.round(n[k]!)) : '',
    ]),
  ) as Targets;

export default function Goals() {
  const current = useCurrentGoal();

  if (current.isPending || current.isError) {
    return (
      <Screen nav="back" title="Goals">
        {current.isPending ? <Loading shape="form" /> : <ErrorState error={current.error} onRetry={() => current.refetch()} />}
      </Screen>
    );
  }
  return <GoalForm goal={current.data} />;
}

/** Starts from the goal in force, or from "maintain" when there is none yet. */
function GoalForm({ goal }: { goal: Goal | null }) {
  const units = useUnits();
  const { profile } = useAuth();
  // Bulking up is offered to adults only. Someone already on it keeps seeing it.
  const adult = !profile?.dateOfBirth || ageOn(profile.dateOfBirth) >= BULK_MIN_AGE;
  const goalTypes = GOAL_TYPES.filter(g => g.value !== 'bulk' || adult || goal?.goalType === 'bulk');
  const calculate = useCalculateTargets();
  const setGoal = useSetGoal();
  const { c } = useTheme();
  const past = (useGoals().data ?? []).filter(g => g.effectiveTo !== null);

  const [goalType, setGoalType] = useState<GoalType>(goal?.goalType ?? 'maintain');
  const [targetWeight, setTargetWeight] = useState(
    goal?.targetWeightKg != null ? String(kgToDisplay(goal.targetWeightKg, units)) : '',
  );
  const [pace, setPace] = useState(goal?.weeklyPaceKg ?? 0.5);
  const [targets, setTargets] = useState<Targets>(toFields(goal ?? {}));
  /** True once the user types their own numbers; those are then sent instead of the calculated ones. */
  const [custom, setCustom] = useState(goal?.isCustom ?? false);

  const base = (): GoalInput => ({
    goalType,
    targetWeightKg: goalType === 'maintain' || parseNumber(targetWeight) === null ? null : displayToKg(parseNumber(targetWeight)!, units),
    weeklyPaceKg: goalType === 'maintain' ? null : pace,
  });

  function recalculate(type = goalType, weeklyPaceKg = pace) {
    calculate.mutate(
      { goalType: type, weeklyPaceKg: type === 'maintain' ? null : weeklyPaceKg },
      {
        onSuccess: t => {
          setTargets(toFields(t));
          setCustom(false);
        },
      },
    );
  }

  // Changing the goal or pace moves the recommended numbers, unless the user set their own.
  function changeType(type: GoalType) {
    setGoalType(type);
    if (!custom) recalculate(type, pace);
  }
  function changePace(value: number) {
    setPace(value);
    if (!custom) recalculate(goalType, value);
  }

  const numbers = Object.fromEntries(TARGET_FIELDS.map(f => [f.key, parseNumber(targets[f.key])])) as Record<string, number | null>;
  const targetKg = parseNumber(targetWeight) !== null ? displayToKg(parseNumber(targetWeight)!, units) : null;
  const targetWeightError =
    goalType !== 'maintain' && targetKg !== null && (targetKg < MIN_WEIGHT_KG || targetKg > MAX_WEIGHT_KG)
      ? `Enter a weight between ${Math.ceil(kgToDisplay(MIN_WEIGHT_KG, units))} and ${Math.floor(kgToDisplay(MAX_WEIGHT_KG, units))} ${weightUnit(units)}.`
      : null;
  const caloriesError =
    numbers.caloriesKcal !== null && (numbers.caloriesKcal < MIN_CALORIES || numbers.caloriesKcal > MAX_CALORIES)
      ? `Between ${fmt(MIN_CALORIES)} and ${fmt(MAX_CALORIES)}.`
      : null;
  const valid =
    TARGET_FIELDS.every(f => numbers[f.key] !== null && numbers[f.key]! >= 0) && !caloriesError && !targetWeightError;

  async function save() {
    try {
      await setGoal.mutateAsync({ ...base(), ...(custom ? (numbers as Partial<Nutrients>) : {}) });
      toast('Goal saved');
      goBack();
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <Screen
      nav="back"
      title="Goals"
      footer={<Button title="Save goal" onPress={save} loading={setGoal.isPending} disabled={!valid || calculate.isPending} />}
    >
      {goalTypes.map(g => (
        <Choice key={g.value} title={g.label} subtitle={g.value === 'bulk' ? g.hint : undefined} icon={g.icon} selected={goalType === g.value} onPress={() => changeType(g.value)} />
      ))}

      {goalType !== 'maintain' && (
        <>
          <Field
            label="Target weight"
            value={targetWeight}
            onChangeText={setTargetWeight}
            keyboardType="decimal-pad"
            suffix={weightUnit(units)}
            error={targetWeightError}
          />
          {goalType === 'bulk' ? (
            // No pace to pick: a bulk eats a set share over what is burned.
            <T v="small" color="textMuted">
              For building muscle with weight training. Your calories are set 15% over what you burn, with 2 g of protein and 1 g of fat for each kg you weigh, and the rest from carbs. Expect to gain about 0.25 to 0.5% of your weight a week. It only builds muscle if you train; without training the extra is stored as fat.
            </T>
          ) : (
            <>
              <T v="label" color="textMuted">
                Pace · about {pace} kg a week
              </T>
              <Segmented value={String(pace)} onChange={v => changePace(Number(v))} options={PACES.map(p => ({ value: String(p.value), label: p.label }))} />
            </>
          )}
        </>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
        <View style={{ flex: 1 }}>
          <T v="h2">Daily targets</T>
          <T v="small" color="textMuted">
            {custom ? 'Using your own numbers.' : 'Recommended for you.'}
          </T>
        </View>
        {custom && <Button title="Use recommended" variant="ghost" small loading={calculate.isPending} onPress={() => recalculate()} />}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {TARGET_FIELDS.map(f => (
          <View key={f.key} style={{ flexBasis: '47%', flexGrow: 1 }}>
            <Field
              label={f.label}
              value={targets[f.key]}
              onChangeText={t => {
                setTargets({ ...targets, [f.key]: t });
                setCustom(true);
              }}
              keyboardType="decimal-pad"
              suffix={f.unit}
              error={f.key === 'caloriesKcal' ? caloriesError : null}
            />
          </View>
        ))}
      </View>

      <T v="small" color="textMuted">
        A new goal applies from today. Earlier days keep the goal they had.
      </T>

      <InlineError error={setGoal.error ?? calculate.error} />

      {past.length > 0 && (
        <>
          <T v="h2" style={{ marginTop: 8 }}>
            Earlier goals
          </T>
          <Card padded={false}>
            {past.map((g, i) => (
              <View
                key={g.id}
                style={[styles.past, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
              >
                <View style={{ flex: 1 }}>
                  <T>{GOAL_TYPES.find(t => t.value === g.goalType)!.label}</T>
                  <T v="caption" color="textMuted">
                    {withYear(g.effectiveFrom)} to {withYear(g.effectiveTo!)}
                  </T>
                </View>
                <T v="small" color="textMuted" num>
                  {fmt(g.caloriesKcal)} kcal · {fmt(g.proteinG)} g protein
                </T>
              </View>
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}

const withYear = (ymd: string) => `${shortDate(ymd)} ${ymd.slice(0, 4)}`;

const styles = StyleSheet.create({
  past: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 60 },
});
