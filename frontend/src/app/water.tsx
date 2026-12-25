import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, tap } from '@/components/Button';
import { Glass } from '@/components/Glass';
import { useEased } from '@/components/Ring';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, ErrorState, Field, InlineError, Loading } from '@/components/ui';
import { useWater, useWaterActions } from '@/hooks/queries';
import { dayLabel, isValidYmd, today } from '@/lib/dates';
import { isLocalId } from '@/lib/offline';
import { playGulp, useGulpReady } from '@/lib/sounds';
import { fmt, parseNumber } from '@/lib/units';
import { useTheme } from '@/theme';

const QUICK = [
  { ml: 150, label: 'Cup' },
  { ml: 250, label: 'Glass' },
  { ml: 500, label: 'Bottle' },
];

/** An amount in litres, to two places at most: "1.25 L", "2 L". */
const litres = (ml: number) => `${Number((ml / 1000).toFixed(2))} L`;

const timeOf =(iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function Water() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ date?: string }>();
  // Opened from the diary for an earlier day, or for today.
  const date = params.date && isValidYmd(params.date) && params.date <= today() ? params.date : today();
  const isToday = date === today();
  const water = useWater(date);
  const { add, remove } = useWaterActions();
  useGulpReady();
  const [custom, setCustom] = useState('');
  const customMl = parseNumber(custom);
  const customValid = customMl !== null && customMl >= 1 && customMl <= 5000;
  // Counts up to the new total while the glass fills.
  const shownMl = useEased(water.data?.totalMl ?? 0);

  return (
    <Screen
      nav="back"
      title={isToday ? 'Water' : `Water · ${dayLabel(date)}`}
      right={
        <Pressable accessibilityRole="button" accessibilityLabel="Water goal and reminders" hitSlop={12} onPress={() => router.push('/reminders')}>
          <Ionicons name="notifications-outline" size={22} color={c.brand} />
        </Pressable>
      }
    >
      {water.isPending ? (
        <Loading shape="detail" />
      ) : water.isError ? (
        <ErrorState error={water.error} onRetry={() => water.refetch()} />
      ) : (
        <>
          <Card style={styles.summary}>
            {/* The glass fills as water is logged, and is full once the goal is reached. */}
            <Glass level={water.data.totalMl / water.data.goalMl} color={c.carbs} />
            <View style={{ flex: 1, gap: 10 }}>
              <View style={styles.total}>
                <T v="display" num>
                  {litres(shownMl)}
                </T>
                <T color="textMuted" num>
                  of {litres(water.data.goalMl)}
                </T>
              </View>
              <View style={styles.progress}>
                <View style={[styles.bar, { flex: 1, backgroundColor: c.track }]}>
                  <View style={[styles.bar, { width: `${Math.min(1, shownMl / water.data.goalMl) * 100}%`, backgroundColor: c.carbs }]} />
                </View>
                <T v="label" num>
                  {Math.round((shownMl / water.data.goalMl) * 100)}%
                </T>
              </View>
              <T v="small" color="textMuted" num>
                {water.data.goalMet ? 'Goal reached. Nicely done.' : `${litres(water.data.remainingMl)} ${isToday ? 'to go today' : 'short of the goal'}`}
              </T>
            </View>
          </Card>

          <View style={styles.quick}>
            {QUICK.map(q => (
              <Pressable
                key={q.ml}
                accessibilityRole="button"
                accessibilityLabel={`Add ${q.ml} millilitres`}
                // The gulp is heard as the tile is touched, not when the finger lifts.
                onPressIn={playGulp}
                onPress={() => {
                  tap();
                  add.mutate({ amountMl: q.ml, logDate: date });
                }}
                style={({ pressed }) => [styles.quickTile, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}
              >
                <Ionicons name="water" size={22} color={c.carbs} />
                {/* Each line takes the tile's whole width, so Android cannot wrap or drop part of it. */}
                <T v="strong" num center numberOfLines={1} style={styles.fill}>
                  +{q.ml} ml
                </T>
                <T v="caption" color="textMuted" center numberOfLines={1} style={styles.fill}>
                  {q.label}
                </T>
              </Pressable>
            ))}
          </View>

          <View style={styles.custom}>
            <View style={{ flex: 1 }}>
              <Field value={custom} onChangeText={setCustom} placeholder="Other amount" keyboardType="number-pad" suffix="ml" accessibilityLabel="Other amount" />
            </View>
            <Button
              title="Add"
              variant="secondary"
              disabled={!customValid}
              style={styles.customAdd}
              onPressIn={playGulp}
              onPress={() => {
                add.mutate({ amountMl: Math.round(customMl!), logDate: date });
                setCustom('');
              }}
            />
          </View>

          <InlineError error={add.error ?? remove.error} />

          {water.data.logs.length > 0 && (
            <>
              <T v="h2" style={{ marginTop: 8 }}>
                {dayLabel(date)}
              </T>
              <Card padded={false}>
                {[...water.data.logs].reverse().map((log, i) => (
                  <View key={log.id} style={[styles.log, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                    <T color="textMuted" num style={{ width: 56 }}>
                      {timeOf(log.loggedAt)}
                    </T>
                    <T v="strong" num style={{ flex: 1 }}>
                      {fmt(log.amountMl)} ml
                    </T>
                    {/* An entry still on its way to the server has no id to remove it by yet. */}
                    {!isLocalId(log.id) && (
                      <Pressable accessibilityRole="button" accessibilityLabel="Remove this entry" hitSlop={10} onPress={() => remove.mutate(log.id)}>
                        <Ionicons name="close" size={20} color={c.textFaint} />
                      </Pressable>
                    )}
                  </View>
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 14 },
  total: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' },
  quick: { flexDirection: 'row', gap: 10 },
  quickTile: { flex: 1, minHeight: 96, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 6 },
  fill: { alignSelf: 'stretch' },
  custom: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  // A set width, with room to spare around the word.
  customAdd: { width: 96, paddingHorizontal: 12 },
  log: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 50 },
});
