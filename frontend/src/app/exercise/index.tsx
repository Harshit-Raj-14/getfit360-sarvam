import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { StepsCard } from '@/components/StepsCard';
import { T } from '@/components/T';
import { TrackCard } from '@/components/TrackCard';
import { Card, Empty, ErrorState, Field, InlineError, Loading } from '@/components/ui';
import type { ExerciseLog } from '@/api/types';
import { useExercise, useExerciseActions } from '@/hooks/queries';
import { confirm } from '@/lib/confirm';
import { dayLabel, isValidYmd, today } from '@/lib/dates';
import { activityIcon, activityLabel, describeLog, formatMinutes, logName, MAX_TITLE, PHONE_STEPS_KEY } from '@/lib/exercise';
import { isLocalId } from '@/lib/offline';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';

/** Everything logged as burned on one day: sports, steps and typed-in calories. */
export default function Exercise() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ date?: string }>();
  // Opened from the diary for an earlier day, or for today.
  const date = params.date && isValidYmd(params.date) && params.date <= today() ? params.date : today();
  const isToday = date === today();
  const exercise = useExercise(date);
  const { remove, rename } = useExerciseActions();
  /** The entry being named, and the name as typed so far. */
  const [naming, setNaming] = useState<ExerciseLog | null>(null);
  const [draft, setDraft] = useState('');

  /** A tracked run or walk is named on its own page. Steps the phone counts, and anything not yet sent, have no name to change. */
  const canName = (log: ExerciseLog) => !log.runId && !isLocalId(log.id) && log.activity !== PHONE_STEPS_KEY;

  function startNaming(log: ExerciseLog) {
    rename.reset();
    setDraft(log.title ?? '');
    setNaming(log);
  }

  async function saveName() {
    if (!naming) return;
    try {
      await rename.mutateAsync({ id: naming.id, title: draft.trim() });
      setNaming(null);
    } catch {
      // Shown in the sheet from the mutation state.
    }
  }

  /** Nothing is removed on a single tap: a slip of the finger would lose the entry and its calories. */
  async function removeLog(log: ExerciseLog) {
    const name = logName(log);
    const sure = await confirm(
      `Delete ${name}?`,
      log.runId
        ? 'This also deletes its tracked route, and takes its calories off the day.'
        : `It will be removed from your activity, and its ${fmt(log.caloriesKcal)} kcal taken off the day.`,
      'Delete',
    );
    if (sure) remove.mutate(log.id);
  }

  return (
    <Screen
      nav="back"
      title={isToday ? 'Activity' : `Activity · ${dayLabel(date)}`}
      footer={
        <>
          <Button
            title="Add activity"
            icon="add"
            onPress={() => router.push({ pathname: '/exercise/add', params: { date } })}
          />
        </>
      }
    >
      {/* First on the page: tracking a run or walk live is what the app is known for. Only as it happens, so only for today. */}
      {isToday && <TrackCard />}

      {exercise.isPending ? (
        <Loading shape="cards" />
      ) : exercise.isError ? (
        <ErrorState error={exercise.error} onRetry={() => exercise.refetch()} />
      ) : (
        <>
          <Card style={styles.summary}>
            <Stat value={fmt(exercise.data.burnedKcal)} label="kcal burned" />
            <Stat value={exercise.data.minutes ? formatMinutes(exercise.data.minutes) : '–'} label="active" />
            <Stat value={exercise.data.steps ? fmt(exercise.data.steps) : '–'} label="steps" />
          </Card>
          <T v="small" color="textMuted">
            Calories you burn are added to what you can eat {isToday ? 'today' : 'that day'}.
          </T>

          <InlineError error={remove.error} />

          {exercise.data.logs.length === 0 ? (
            <Card>
              <Empty
                icon="fitness-outline"
                title="Nothing logged yet"
                hint="Add a sport, a walk, your steps for the day, or type in calories from a watch or a gym machine."
              />
            </Card>
          ) : (
            <Card padded={false}>
              {[...exercise.data.logs].reverse().map((log, i) => (
                // A run or walk tracked with the app opens its own page: the route, the numbers and the share card.
                <Pressable
                  key={log.id}
                  disabled={!log.runId && !canName(log)}
                  accessibilityRole={log.runId || canName(log) ? 'button' : undefined}
                  accessibilityHint={log.runId ? 'Opens the route and details' : canName(log) ? 'Opens its name to change' : undefined}
                  onPress={() => (log.runId ? router.push({ pathname: '/run/[id]', params: { id: log.runId } }) : startNaming(log))}
                  style={({ pressed }) => [styles.log, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
                >
                  <View style={[styles.icon, { backgroundColor: c.brandSoft }]}>
                    <Ionicons name={activityIcon(log.activity)} size={18} color={c.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <T v="strong" numberOfLines={1}>
                      {logName(log)}
                    </T>
                    {describeLog(log) !== '' && (
                      <T v="caption" color="textMuted">
                        {describeLog(log)}
                        {log.activity === PHONE_STEPS_KEY && ' · counted by your phone'}
                        {log.runId && ' · tracked · tap for the route'}
                      </T>
                    )}
                  </View>
                  <T v="label" num>
                    {fmt(log.caloriesKcal)}
                    <T v="caption" color="textMuted">
                      {' '}
                      kcal
                    </T>
                  </T>
                  {/* Something logged offline can be removed once it has been sent. */}
                  {!isLocalId(log.id) && log.activity !== PHONE_STEPS_KEY && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${logName(log)}`}
                      hitSlop={10}
                      onPress={() => removeLog(log)}
                    >
                      <Ionicons name="close" size={20} color={c.textFaint} />
                    </Pressable>
                  )}
                </Pressable>
              ))}
            </Card>
          )}
          {exercise.data.logs.some(canName) && (
            <T v="caption" color="textMuted" center>
              {'Tap an activity to give it your own name, like "Sunday morning walk".'}
            </T>
          )}

          {/* Only while counting is off. Once on, it is seen and turned off under Steps on Add activity. */}
          <StepsCard />

          {/* The runs and walks tracked with the app. */}
          <Card onPress={() => router.push('/run/history')} style={styles.runs}>
            <View style={[styles.icon, { backgroundColor: c.brandSoft }]}>
              <Ionicons name="map-outline" size={18} color={c.brand} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="strong">Your runs, walks and rides</T>
              <T v="caption" color="textMuted">
                Routes you tracked, with distance and pace
              </T>
            </View>
            <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
          </Card>
        </>
      )}
      <Sheet visible={naming !== null} onClose={() => setNaming(null)} title="Name this activity">
        <Field
          label="Name"
          value={draft}
          onChangeText={setDraft}
          maxLength={MAX_TITLE}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={saveName}
          placeholder="e.g. Sunday morning walk"
        />
        {naming && (
          <T v="small" color="textMuted">
            {`Shown in place of "${activityLabel(naming.activity)}". Leave it empty to go back to that.`}
          </T>
        )}
        <InlineError error={rename.error} />
        <Button title="Save" onPress={saveName} loading={rename.isPending} />
      </Sheet>
    </Screen>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <T v="h2" num>
        {value}
      </T>
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', paddingVertical: 22 },
  log: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 62 },
  runs: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
