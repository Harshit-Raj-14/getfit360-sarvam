import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { Goal, MealPlan, MealPlanInput, MealType, PlanItem, Sex } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { useCurrentGoal, usePlanActions } from '@/hooks/queries';
import { foodPicker } from '@/lib/draft';
import { MIN_CALORIES, scaleItem } from '@/lib/nutrition';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { Button } from './Button';
import { DayTabs, PlanMeals } from './PlanMeals';
import { Screen } from './Screen';
import { T } from './T';
import { Field, InlineError, Stepper } from './ui';
import { goBack } from '@/lib/nav';

/** The server's limit on a plan's length. */
const MAX_PLAN_DAYS = 31;

/** Whose plan it is when it is not the user's own: a dietitian building or changing one for a client. */
export interface PlanOwner {
  /** Their first name, for the wording on the page. */
  name: string;
  /** Their sex and goal, for the calorie advice. */
  sex: Sex | null;
  goal: Goal | null;
  /** Saves the plan and leaves the page. Throws when it could not be saved. */
  save: (input: MealPlanInput) => Promise<void>;
  saving: boolean;
  error: unknown;
  /** Shown above the save button, e.g. a switch. */
  extra?: React.ReactNode;
  /** The page's title, when "New plan for …" does not fit (a plan for the library). */
  title?: string;
  /** What the save button says, when it does more than save (it sends the plan). */
  saveLabel?: string;
}

/**
 * Builds a new plan, or edits `plan` when one is passed. A plan repeats after its last day.
 * With `owner` the plan is someone else's: it is saved their way and the advice is about them.
 */
export function PlanEditor({
  plan,
  owner,
  startFrom,
}: {
  plan?: MealPlan;
  owner?: PlanOwner;
  /** A plan to begin a new one from: its name, days and foods are filled in, ready to change. */
  startFrom?: MealPlan;
}) {
  const { create, update } = usePlanActions();
  const first = plan ?? startFrom;
  const [name, setName] = useState(first?.name ?? '');
  const [description, setDescription] = useState(first?.description ?? '');
  const [days, setDays] = useState(first?.durationDays ?? 1);
  const [dayIndex, setDayIndex] = useState(1);
  // The foods of a plan being copied are new foods of the new plan: they do not keep their ids.
  const [items, setItems] = useState<PlanItem[]>(() => (plan ? (plan.items ?? []) : (startFrom?.items ?? []).map(({ id: _id, ...item }) => item)));
  /** Set by a tap on Save while something is missing, so the reason is shown from then on. */
  const [triedToSave, setTriedToSave] = useState(false);
  const { profile } = useAuth();
  const ownGoal = useCurrentGoal().data;
  const goal = owner ? owner.goal : ownGoal;
  const sex = owner ? owner.sex : profile?.sex;
  const whose = owner ? `${owner.name}'s` : 'your';

  // Leaving this screen hands picked foods back to the meal draft.
  useEffect(() => () => foodPicker.setReceiver(null), []);

  function changeDays(next: number) {
    const count = Math.min(MAX_PLAN_DAYS, next);
    setDays(count);
    if (dayIndex > count) setDayIndex(count);
  }

  function addTo(mealType: MealType) {
    foodPicker.setReceiver(item => setItems(prev => [...prev, { ...item, dayIndex, mealType }]));
    router.push('/log/search');
  }

  function copyPreviousDay() {
    setItems(prev => [
      ...prev,
      ...prev.filter(i => i.dayIndex === dayIndex - 1).map(({ id: _id, ...rest }) => ({ ...rest, dayIndex })),
    ]);
  }

  const kept = items.filter(i => i.dayIndex <= days);
  const dropped = items.length - kept.length;
  const dayItems = items.filter(i => i.dayIndex === dayIndex);
  const dayKcal = dayItems.reduce((s, i) => s + i.caloriesKcal, 0);
  const canCopy = dayIndex > 1 && dayItems.length === 0 && items.some(i => i.dayIndex === dayIndex - 1);
  const saving = owner ? owner.saving : create.isPending || update.isPending;

  // What stops the plan being saved. Shown once the user has tapped Save.
  const missing = name.trim().length < 2 ? 'Give the plan a name first.' : kept.length === 0 ? 'Add at least one food to the plan.' : null;

  // How the day compares with the user's calorie goal. Advice only: the plan can still be saved.
  const minimum = MIN_CALORIES[sex ?? 'other'];
  const dayName = days > 1 ? `Day ${dayIndex}` : 'This plan';
  const calorieAdvice =
    dayItems.length === 0
      ? null
      : dayKcal < minimum
        ? `${dayName} adds up to ${fmt(dayKcal)} kcal. ${owner ? `${owner.name.charAt(0).toUpperCase()}${owner.name.slice(1)} should eat` : 'Eat'} at least ${fmt(minimum)} kcal a day; add more food if this is the whole day.`
        : !goal
          ? null
          : goal.goalType === 'lose' && dayKcal > goal.caloriesKcal
            ? `${dayName} adds up to ${fmt(dayKcal)} kcal. To lose weight, ${whose} goal is at most ${fmt(goal.caloriesKcal)} kcal a day.`
            : (goal.goalType === 'gain' || goal.goalType === 'bulk') && dayKcal < goal.caloriesKcal
              ? `${dayName} adds up to ${fmt(dayKcal)} kcal. To ${goal.goalType === 'bulk' ? 'bulk up' : 'gain weight'}, ${whose} goal is at least ${fmt(goal.caloriesKcal)} kcal a day.`
              : goal.goalType === 'maintain' && Math.abs(dayKcal - goal.caloriesKcal) > goal.caloriesKcal * 0.1
                ? `${dayName} adds up to ${fmt(dayKcal)} kcal. To stay at ${owner ? 'their' : 'your'} weight, ${whose} goal is about ${fmt(goal.caloriesKcal)} kcal a day.`
                : null;

  async function save() {
    if (missing) return setTriedToSave(true);
    // Only a dietitian writes the note, so a user changing a plan of theirs leaves it as it is.
    const input = { name: name.trim(), ...(owner ? { description: description.trim() || null } : null), durationDays: days, items: kept };
    try {
      if (owner) {
        await owner.save(input);
      } else if (plan) {
        await update.mutateAsync({ id: plan.id, input });
        toast('Plan saved');
        goBack();
      } else {
        const saved = await create.mutateAsync(input);
        toast('Plan saved');
        router.replace({ pathname: '/plans/[id]', params: { id: saved.id } });
      }
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <Screen
      nav="back"
      title={owner?.title ?? (owner ? `${plan ? 'Edit plan' : 'New plan'} for ${owner.name}` : plan ? 'Edit plan' : 'New plan')}
      footer={
        <>
          {owner?.extra}
          {triedToSave && <InlineError error={missing} />}
          <InlineError error={owner ? owner.error : (create.error ?? update.error)} />
          <Button title={owner?.saveLabel ?? (plan ? 'Save changes' : 'Save plan')} onPress={save} loading={saving} />
        </>
      }
    >
      <Field label="Plan name" value={name} onChangeText={setName} placeholder="e.g. Weekday meals" />
      {/* A dietitian's plan can say what it is for; a user's own plan needs no explaining to themselves. */}
      {owner && (
        <Field
          label={`Note for ${owner.name} (optional)`}
          value={description}
          onChangeText={setDescription}
          placeholder="e.g. High protein, light dinners. Drink water before each meal."
          maxLength={500}
        />
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <T v="strong">Days in the plan</T>
          <T v="small" color="textMuted">
            {days === 1 ? 'The same meals every day.' : `Repeats every ${days} days.`}
          </T>
        </View>
        <Stepper value={days} onChange={changeDays} step={1} />
      </View>

      {days > 1 && <DayTabs days={days} value={dayIndex} onChange={setDayIndex} />}

      <T v="small" color="textMuted">
        {dayItems.length
          ? `${fmt(dayKcal)} kcal ${days > 1 ? `on day ${dayIndex}` : 'a day'}`
          : days > 1
            ? `Add what ${owner ? `${owner.name} should` : 'you would'} eat on day ${dayIndex}.`
            : `Add what ${owner ? `${owner.name} should` : 'you would'} eat in a typical day.`}
      </T>
      {canCopy && (
        <Button
          title={`Copy day ${dayIndex - 1}`}
          variant="secondary"
          small
          icon="copy-outline"
          onPress={copyPreviousDay}
          style={{ alignSelf: 'flex-start' }}
        />
      )}

      <InlineError error={calorieAdvice} />

      <PlanMeals
        items={dayItems}
        onAdd={addTo}
        onRemove={item => setItems(prev => prev.filter(i => i !== item))}
        onQuantity={(item, quantity) => setItems(prev => prev.map(i => (i === item ? scaleItem(item, quantity) : i)))}
        onInstructions={(item, cookingInstructions) => setItems(prev => prev.map(i => (i === item ? { ...item, cookingInstructions } : i)))}
      />
      <T v="caption" color="textFaint">
        Tap the chef&apos;s hat on a food to say how it should be cooked. The instructions stay behind the hat until it is tapped.
      </T>

      {dropped > 0 && (
        <T v="small" color="textMuted">
          {dropped} {dropped === 1 ? 'food' : 'foods'} on later days will be removed when you save.
        </T>
      )}
    </Screen>
  );
}
