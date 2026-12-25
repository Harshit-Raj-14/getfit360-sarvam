import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientOverview } from '@/api/dietitianTypes';
import type { Goal, GoalInput, GoalType, Nutrients } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { Sheet } from '@/components/Sheet';
import { T } from '@/components/T';
import { Field, InlineError } from '@/components/ui';
import { useClientActions } from '@/hooks/dietitian';
import { ageOn } from '@/lib/dates';
import { BULK_MIN_AGE, GOAL_TYPES } from '@/lib/meals';
import { fatAndCarbs, fiberTargetG, MAX_PROTEIN_SHARE, MIN_CARBS_G, sugarTargetG } from '@/lib/nutrition';
import { toast } from '@/lib/toast';
import { displayToKg, fmt, kgToDisplay, parseNumber, weightUnit } from '@/lib/units';
import { radius, useTheme } from '@/theme';

// The server's limits, as on the client's own goal page.
const MIN_WEIGHT_KG = 20;
const MAX_WEIGHT_KG = 400;
const MIN_CALORIES = 800;
const MAX_CALORIES = 10000;
/** The pace a goal to lose or gain starts with when the client never picked one. */
const DEFAULT_PACE_KG = 0.5;

/**
 * The rest of a day's targets from the two numbers a dietitian sets, split the way the app
 * splits a recommended goal (lib/nutrition.ts). Her protein is kept as she typed it.
 */
function targetsFrom(caloriesKcal: number, proteinG: number, sodiumMg: number): Nutrients {
  return {
    caloriesKcal,
    proteinG,
    ...fatAndCarbs(caloriesKcal, proteinG),
    sugarG: sugarTargetG(caloriesKcal),
    fiberG: fiberTargetG(caloriesKcal),
    sodiumMg,
  };
}

const sameNumber = (a: number, b: number) => Math.round(a) === Math.round(b);

interface Props {
  clientId: string;
  /** The client's first name, for the wording. */
  name: string;
  goal: Goal | null;
  profile: ClientOverview['profile'];
  onClose: () => void;
}

/**
 * The essentials of a client's goal: what they are working towards, calories, protein and a
 * target weight. Shown only while open, so it always starts from the goal in force.
 */
export function ClientGoalSheet({ clientId, name, goal, profile, onClose }: Props) {
  const { c } = useTheme();
  const { setGoal } = useClientActions();
  const units = profile.unitSystem;
  // Bulking up is offered for adults only. Someone already on it keeps seeing it.
  const adult = !profile.dateOfBirth || ageOn(profile.dateOfBirth) >= BULK_MIN_AGE;
  const goalTypes = GOAL_TYPES.filter(g => g.value !== 'bulk' || adult || goal?.goalType === 'bulk');

  const [goalType, setGoalType] = useState<GoalType>(goal?.goalType ?? 'maintain');
  const [calories, setCalories] = useState(goal ? String(Math.round(goal.caloriesKcal)) : '');
  const [protein, setProtein] = useState(goal ? String(Math.round(goal.proteinG)) : '');
  const [targetWeight, setTargetWeight] = useState(goal?.targetWeightKg != null ? String(kgToDisplay(goal.targetWeightKg, units)) : '');

  const kcal = parseNumber(calories);
  const grams = parseNumber(protein);
  const empty = calories.trim() === '' && protein.trim() === '';
  const targetKg = parseNumber(targetWeight) !== null ? displayToKg(parseNumber(targetWeight)!, units) : null;
  /** True while the two boxes still hold the numbers of the goal in force. */
  const untouched = !!goal && kcal !== null && grams !== null && sameNumber(kcal, goal.caloriesKcal) && sameNumber(grams, goal.proteinG);

  function changeType(type: GoalType) {
    setGoalType(type);
    // Numbers that were right for the old goal are not right for a new one. Left as they
    // were, they are cleared, so the recommended ones are worked out; her own are kept.
    if (untouched && type !== goal?.goalType) {
      setCalories('');
      setProtein('');
    }
  }

  const caloriesError =
    kcal !== null && (kcal < MIN_CALORIES || kcal > MAX_CALORIES)
      ? `Between ${fmt(MIN_CALORIES)} and ${fmt(MAX_CALORIES)}.`
      : calories.trim() !== '' && kcal === null
        ? 'Enter a number.'
        : null;
  const proteinError = grams !== null && grams <= 0 ? 'More than 0.' : protein.trim() !== '' && grams === null ? 'Enter a number.' : null;
  const pairError = !empty && (calories.trim() === '' || protein.trim() === '') ? 'Fill in both calories and protein, or leave both empty.' : null;
  const targetWeightError =
    goalType !== 'maintain' && targetWeight.trim() !== '' && (targetKg === null || targetKg < MIN_WEIGHT_KG || targetKg > MAX_WEIGHT_KG)
      ? `Enter a weight between ${Math.ceil(kgToDisplay(MIN_WEIGHT_KG, units))} and ${Math.floor(kgToDisplay(MAX_WEIGHT_KG, units))} ${weightUnit(units)}.`
      : null;
  const valid = !caloriesError && !proteinError && !pairError && !targetWeightError;

  // Her own numbers go with the rest of the day's targets worked out from them. Numbers the
  // app recommended and she did not touch are left to the app, so the goal stays a recommended one.
  const own = kcal !== null && grams !== null && !(untouched && goal && !goal.isCustom && goalType === goal.goalType);
  const targets: Nutrients | null =
    kcal === null || grams === null || !own
      ? null
      : untouched && goal
      ? {
          caloriesKcal: goal.caloriesKcal,
          proteinG: goal.proteinG,
          carbsG: goal.carbsG,
          fatG: goal.fatG,
          sugarG: goal.sugarG,
          fiberG: goal.fiberG,
          sodiumMg: goal.sodiumMg,
        }
        : targetsFrom(kcal, grams, goal?.sodiumMg ?? 2300);
  const hint = empty
    ? `Left empty, the app works out the recommended numbers for ${name} from their body and this goal.`
    : targets
      ? `With these, carbs come to about ${fmt(targets.carbsG)} g and fat to about ${fmt(targets.fatG)} g a day.`
      : untouched
        ? `These are the numbers recommended for ${name}. Change them to set your own.`
        : null;
  // Too much protein for the calories leaves too little carbohydrate. Allowed, but said.
  const proteinShare = targets && targets.caloriesKcal > 0 ? (targets.proteinG * 4) / targets.caloriesKcal : 0;
  const balanceWarning =
    targets && !untouched && (targets.carbsG < MIN_CARBS_G || proteinShare > MAX_PROTEIN_SHARE)
      ? `That is ${Math.round(proteinShare * 100)}% of the calories from protein, leaving ${fmt(targets.carbsG)} g of carbs. ` +
        `The usual advice is no more than ${Math.round(MAX_PROTEIN_SHARE * 100)}% from protein and at least ${MIN_CARBS_G} g of carbs a day.`
      : null;

  async function save() {
    const input: GoalInput = {
      goalType,
      targetWeightKg: goalType === 'maintain' ? null : targetKg,
      weeklyPaceKg: goalType === 'maintain' ? null : (goal?.weeklyPaceKg ?? DEFAULT_PACE_KG),
      ...(targets ?? {}),
    };
    try {
      await setGoal.mutateAsync({ clientId, input });
      toast('Goal saved');
      onClose();
    } catch {
      // Shown above the button from the mutation state.
    }
  }

  return (
    <Sheet visible onClose={onClose} title={goal ? `${name}'s goal` : `Set a goal for ${name}`}>
      <View style={styles.types}>
        {goalTypes.map(g => {
          const selected = g.value === goalType;
          return (
            <Pressable
              key={g.value}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => {
                tap();
                changeType(g.value);
              }}
              style={[styles.type, { backgroundColor: selected ? c.brandSoft : c.surfaceAlt, borderColor: selected ? c.brand : 'transparent' }]}
            >
              <Ionicons name={g.icon} size={18} color={selected ? c.brand : c.textMuted} />
              <T v="label" color={selected ? 'brand' : 'text'} numberOfLines={1} style={{ flexShrink: 1 }}>
                {g.label}
              </T>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.pair}>
        <View style={{ flex: 1 }}>
          <Field label="Calories a day" value={calories} onChangeText={setCalories} keyboardType="number-pad" suffix="kcal" error={caloriesError} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Protein a day" value={protein} onChangeText={setProtein} keyboardType="number-pad" suffix="g" error={proteinError} />
        </View>
      </View>
      {hint && (
        <T v="small" color="textMuted">
          {hint}
        </T>
      )}
      {balanceWarning && (
        <T v="small" color="danger">
          {balanceWarning}
        </T>
      )}

      {goalType !== 'maintain' && (
        <Field
          label="Target weight (optional)"
          value={targetWeight}
          onChangeText={setTargetWeight}
          keyboardType="decimal-pad"
          suffix={weightUnit(units)}
          error={targetWeightError}
        />
      )}

      <T v="small" color="textMuted">
        The new goal applies from today. {name} sees it in the app at once; earlier days keep the goal they had.
      </T>

      <InlineError error={pairError} />
      <InlineError error={setGoal.error} />
      <Button title="Save goal" onPress={save} loading={setGoal.isPending} disabled={!valid} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Two across.
  type: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  pair: { flexDirection: 'row', gap: 10 },
});
