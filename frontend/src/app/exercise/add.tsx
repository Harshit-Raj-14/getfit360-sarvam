import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ExerciseInput, ExerciseIntensity } from '@/api/types';
import { useUnits } from '@/auth/AuthContext';
import { Button, tap } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { TrackCard } from '@/components/TrackCard';
import { Card, Choice, Field, InlineError, Segmented } from '@/components/ui';
import { useExerciseActions, useLatestWeightKg } from '@/hooks/queries';
import { dayLabel, isValidYmd, today } from '@/lib/dates';
import {
  ACTIVITIES,
  type Activity,
  activityCalories,
  formatMinutes,
  INTENSITIES,
  MANUAL_KEY,
  MAX_TITLE,
  stepCalories,
  STEPS_KEY,
} from '@/lib/exercise';
import { openStepsSettings, turnStepsOff, turnStepsOn, useStepsState } from '@/lib/steps';
import { toast } from '@/lib/toast';
import { fmt, formatWeight, parseNumber } from '@/lib/units';
import { useTheme } from '@/theme';
import { goBack } from '@/lib/nav';
import { KINDS, kindOfActivity } from '@/lib/run';

type Mode = 'activity' | 'steps' | 'manual';

const MODES: { value: Mode; label: string }[] = [
  { value: 'activity', label: 'Activity' },
  { value: 'steps', label: 'Steps' },
  { value: 'manual', label: 'Calories' },
];

const DURATIONS = [15, 30, 45, 60, 90, 120];
const MAX_MINUTES = 24 * 60;
const MAX_STEPS = 200000;
const MAX_KCAL = 20000;

/** An example of a name, by activity key, to show what the name box is for. */
const NAME_IDEAS: Record<string, string> = {
  walking: 'Sunday morning walk',
  running: 'Evening run with a friend',
  cycling: 'Ride to the lake',
  gym: 'Leg day with a friend',
  yoga: 'Morning yoga',
};

/** Log calories burned: pick an activity and how hard it was, enter steps, or type the calories. */
export default function AddExercise() {
  const { c } = useTheme();
  const units = useUnits();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date && isValidYmd(params.date) && params.date <= today() ? params.date : today();
  const weightKg = useLatestWeightKg();
  const { add } = useExerciseActions();
  // The phone's own counting, apart from `steps`, the number typed in below.
  const phoneSteps = useStepsState();
  const stepsOn = phoneSteps.state === 'on';

  const [mode, setMode] = useState<Mode>('activity');
  const [activity, setActivity] = useState<Activity | null>(null);
  const [otherName, setOtherName] = useState('');
  /** The user's own name for this one time, such as "Sunday morning walk". Left empty, the activity's name is shown. */
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState('');
  const [intensity, setIntensity] = useState<ExerciseIntensity>('moderate');
  const [steps, setSteps] = useState('');
  const [manualName, setManualName] = useState('');
  /** Set once the user types their own number; until then the estimate is used. */
  const [calories, setCalories] = useState<string | null>(null);

  const minutesN = parseNumber(minutes);
  const stepsN = parseNumber(steps);
  const minutesOk = minutesN !== null && Number.isInteger(minutesN) && minutesN >= 1 && minutesN <= MAX_MINUTES;
  const stepsOk = stepsN !== null && Number.isInteger(stepsN) && stepsN >= 1 && stepsN <= MAX_STEPS;

  const estimate =
    mode === 'activity' && activity && minutesOk
      ? activityCalories(activity, intensity, minutesN, weightKg)
      : mode === 'steps' && stepsOk
        ? stepCalories(stepsN, weightKg)
        : null;
  const typed = calories !== null ? parseNumber(calories) : null;
  const kcal = calories !== null ? typed : estimate;
  const kcalOk = kcal !== null && kcal >= 0 && kcal <= MAX_KCAL;

  const isOther = activity?.key === 'other';
  /** Running, walking and cycling can be tracked live instead of typed in. */
  const trackable = kindOfActivity(activity?.key);
  const valid =
    kcalOk &&
    (mode === 'activity'
      ? activity !== null && minutesOk && (!isOther || otherName.trim().length > 1)
      : mode === 'steps'
        ? stepsOk
        : true);

  function changeMode(next: Mode) {
    setMode(next);
    setCalories(next === 'manual' ? '' : null);
  }

  async function save() {
    const input: ExerciseInput =
      mode === 'activity'
        ? {
            // Something not on the list is stored in the user's own words.
            activity: isOther && otherName.trim() ? otherName.trim() : activity!.key,
            title: title.trim() || null,
            intensity,
            durationMin: minutesN!,
            caloriesKcal: kcal!,
          }
        : mode === 'steps'
          ? { activity: STEPS_KEY, steps: stepsN!, caloriesKcal: kcal! }
          : { activity: manualName.trim() || MANUAL_KEY, caloriesKcal: kcal! };
    try {
      await add.mutateAsync({ ...input, logDate: date });
      toast(`${fmt(kcal)} kcal burned added`);
      goBack();
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <Screen
      nav="back"
      title={date === today() ? 'Add activity' : `Add activity · ${dayLabel(date)}`}
      footer={
        <Button
          title={kcalOk && valid ? `Save · ${fmt(kcal)} kcal burned` : 'Save'}
          onPress={save}
          loading={add.isPending}
          disabled={!valid}
        />
      }
    >
      <Segmented options={MODES} value={mode} onChange={changeMode} />

      {mode === 'activity' && (
        <>
          {/* Ahead of the sports: a run or walk can be tracked live instead of typed in. Only as it happens, so only for today. */}
          {date === today() && <TrackCard />}

          <T v="label" color="textMuted">
            {date === today() ? 'Or log what you did' : 'What did you do?'}
          </T>
          <View style={styles.grid}>
            {ACTIVITIES.map(a => {
              const selected = activity?.key === a.key;
              return (
                <Pressable
                  key={a.key}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    tap();
                    // A second tap on the one picked takes it back.
                    setActivity(selected ? null : a);
                    setCalories(null);
                  }}
                  style={[styles.chip, { backgroundColor: selected ? c.brandSoft : c.surface, borderColor: selected ? c.brand : 'transparent' }]}
                >
                  <Ionicons name={a.icon} size={17} color={selected ? c.brand : c.textMuted} />
                  <T v="label" color={selected ? 'brand' : 'text'}>
                    {a.label}
                  </T>
                </Pressable>
              );
            })}
          </View>

          {trackable && date === today() && (
            <Card style={{ gap: 10 }}>
              <T v="small" color="textMuted">
                Going now? Track it and the app measures the distance, time and {KINDS[trackable].speed ? 'speed' : 'pace'}, and draws your route.
              </T>
              <Button
                title={`Track this ${KINDS[trackable].noun}`}
                icon="navigate"
                variant="secondary"
                small
                onPress={() => router.replace({ pathname: '/run', params: { kind: trackable } })}
              />
            </Card>
          )}

          {isOther && <Field label="What was it?" value={otherName} onChangeText={setOtherName} placeholder="e.g. Rowing" />}

          {activity && (
            <>
              <Field
                label="For how long?"
                value={minutes}
                onChangeText={t => {
                  setMinutes(t.replace(/\D/g, ''));
                  setCalories(null);
                }}
                keyboardType="number-pad"
                suffix="minutes"
                placeholder="60"
                error={minutes !== '' && !minutesOk ? 'Enter the time in minutes, up to 24 hours.' : null}
              />
              <View style={styles.quick}>
                {DURATIONS.map(d => (
                  <Pressable
                    key={d}
                    accessibilityRole="button"
                    accessibilityLabel={`${d} minutes`}
                    onPress={() => {
                      tap();
                      setMinutes(String(d));
                      setCalories(null);
                    }}
                    style={[styles.quickChip, { backgroundColor: minutes === String(d) ? c.text : c.surfaceAlt }]}
                  >
                    <T v="label" color={minutes === String(d) ? 'bg' : 'textMuted'}>
                      {formatMinutes(d)}
                    </T>
                  </Pressable>
                ))}
              </View>

              <T v="label" color="textMuted">
                How hard was it?
              </T>
              {INTENSITIES.map(i => (
                <Choice
                  key={i.value}
                  title={i.label}
                  subtitle={i.hint}
                  selected={intensity === i.value}
                  onPress={() => {
                    setIntensity(i.value);
                    setCalories(null);
                  }}
                />
              ))}

              <Field
                label="Give it a name (optional)"
                value={title}
                onChangeText={setTitle}
                maxLength={MAX_TITLE}
                placeholder={`e.g. ${NAME_IDEAS[activity.key] ?? 'Sunday morning session'}`}
              />
            </>
          )}
        </>
      )}

      {mode === 'steps' && (
        <>
          {/* Once counting is on, this is the one place it is shown, and where it is turned off. */}
          {phoneSteps.ready && stepsOn && (
            <Card style={{ gap: 10 }}>
              <View style={styles.stepsHead}>
                <Ionicons name="footsteps" size={18} color={c.brand} />
                <T v="strong" style={{ flex: 1 }}>
                  Your steps are counted automatically
                </T>
              </View>
              <T v="small" color="textMuted">
                Steps are counted by your phone and updated when you open the app. Steps taken during a tracked run are not
                counted twice: the run has its own calories.
              </T>
              <View style={styles.stepsActions}>
                <Button title="Stop counting steps" variant="secondary" small onPress={turnStepsOff} />
              </View>
            </Card>
          )}
          {/* What is read, and why, is said before the phone asks for the permission. */}
          {phoneSteps.ready && phoneSteps.state !== 'unsupported' && !stepsOn && (
            <Card style={{ gap: 10 }}>
              <View style={styles.stepsHead}>
                <Ionicons name="footsteps" size={18} color={c.brand} />
                <T v="strong" style={{ flex: 1 }}>
                  Count my steps automatically
                </T>
              </View>
              <T v="small" color="textMuted">
                {phoneSteps.state === 'off'
                  ? 'Your phone counts your steps all day. If you turn this on, GetFit 360 reads your daily step count and uses it only to add the calories you burn walking to your day. It reads nothing else, and you can turn it off at any time.'
                  : phoneSteps.state === 'denied'
                    ? 'The app is not allowed to read your steps. Allow it in Settings to have them counted.'
                    : 'Reading steps needs the Health Connect app from Google, installed and up to date.'}
              </T>
              {phoneSteps.state === 'off' ? (
                <View style={styles.stepsActions}>
                  <Button title="Turn on step counting" icon="footsteps-outline" small onPress={turnStepsOn} />
                  <Button title="Privacy policy" variant="ghost" small onPress={() => router.push('/privacy')} />
                </View>
              ) : (
                <View style={styles.stepsActions}>
                  {phoneSteps.state === 'denied' && <Button title="Open settings" variant="secondary" small onPress={openStepsSettings} />}
                  <Button title="Try again" variant="secondary" small onPress={turnStepsOn} />
                  <Button title="Turn off" variant="ghost" small onPress={turnStepsOff} />
                </View>
              )}
            </Card>
          )}
          {phoneSteps.state !== 'on' && phoneSteps.state !== 'unsupported' && (
            <T v="label" color="textMuted">
              Or type them in
            </T>
          )}
          <Field
            label="Steps walked"
            value={steps}
            onChangeText={t => {
              setSteps(t.replace(/\D/g, ''));
              setCalories(null);
            }}
            keyboardType="number-pad"
            suffix="steps"
            placeholder="6000"
            error={steps !== '' && !stepsOk ? `Enter a number of steps up to ${fmt(MAX_STEPS)}.` : null}
          />
          {stepsOn && (
            <InlineError error="Your phone is already counting your steps for you. Steps typed here are added on top, so only add ones the phone missed." />
          )}
          <T v="small" color="textMuted">
            Take the number from your phone or watch. Add it once for the day, or in parts as you go.
          </T>
        </>
      )}

      {mode === 'manual' && (
        <>
          <Field label="What for? (optional)" value={manualName} onChangeText={setManualName} placeholder="e.g. Treadmill, from my watch" />
          <T v="small" color="textMuted">
            Use this when a watch, a gym machine or another app already told you the calories.
          </T>
        </>
      )}

      {(mode === 'manual' || estimate !== null) && (
        <Card style={{ gap: 10 }}>
          <Field
            label={mode === 'manual' ? 'Calories burned' : 'Calories burned (you can change this)'}
            value={calories ?? String(estimate ?? '')}
            onChangeText={setCalories}
            keyboardType="decimal-pad"
            suffix="kcal"
            error={kcal !== null && !kcalOk ? `Enter a number up to ${fmt(MAX_KCAL)}.` : null}
          />
          {mode !== 'manual' && (
            <T v="caption" color="textMuted">
              {calories === null
                ? `An estimate for your weight of ${formatWeight(weightKg, units)}.`
                : `Your own number. The estimate was ${fmt(estimate)} kcal.`}
            </T>
          )}
          {mode !== 'manual' && calories !== null && (
            <Button title="Use the estimate" variant="ghost" small onPress={() => setCalories(null)} style={{ alignSelf: 'flex-start' }} />
          )}
        </Card>
      )}

      <InlineError error={add.error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 40, borderRadius: 20, borderWidth: 1.5 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stepsHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepsActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickChip: { paddingHorizontal: 14, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
