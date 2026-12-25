import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WeightLog } from '@/api/types';
import { useUnits } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { LineChart } from '@/components/Charts';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Field, InlineError } from '@/components/ui';
import { useLogWeight, useWeights } from '@/hooks/queries';
import { dayLabel, shortDate, today } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { displayToKg, formatWeight, kgToDisplay, parseNumber, weightUnit } from '@/lib/units';
import { useTheme } from '@/theme';
import { goBack } from '@/lib/nav';

// The server's limits for a logged weight.
const MIN_WEIGHT_KG = 20;
const MAX_WEIGHT_KG = 400;
/** The start of every weight's history: before anyone could have logged one. */
const EVER = '2000-01-01';
/** Weights listed at the top. */
const RECENT = 10;
/** Weights in the graph: the latest ones. */
const CHARTED = 30;
/** Older weights shown at each tap. */
const OLDER_PAGE = 20;

export default function LogWeight() {
  const { c } = useTheme();
  const units = useUnits();
  const logWeight = useLogWeight();
  const history = useWeights(EVER);
  const [text, setText] = useState('');
  const [shownOlder, setShownOlder] = useState(0);

  const value = parseNumber(text);
  const weightKg = value !== null ? displayToKg(value, units) : null;
  const valid = weightKg !== null && weightKg >= MIN_WEIGHT_KG && weightKg <= MAX_WEIGHT_KG;
  const rangeError =
    text.trim() !== '' && !valid
      ? `Enter a weight between ${Math.ceil(kgToDisplay(MIN_WEIGHT_KG, units))} and ${Math.floor(kgToDisplay(MAX_WEIGHT_KG, units))} ${weightUnit(units)}.`
      : null;
  // Newest first. One weight a day at most, so even years of them are a short list to fetch.
  const all = [...(history.data ?? [])].reverse();
  const recent = all.slice(0, RECENT);
  const older = all.slice(RECENT, RECENT + shownOlder);
  const olderLeft = all.length - RECENT - shownOlder;
  // The graph follows the latest weights, oldest on the left.
  const charted = all.slice(0, CHARTED).reverse();
  const loggedToday = history.data?.some(e => e.loggedOn === today());

  async function save() {
    try {
      await logWeight.mutateAsync({ weightKg: weightKg!, loggedOn: today() });
      toast('Weight saved');
      goBack();
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <Screen
      nav="close"
      title="Log weight"
      footer={<Button title="Save" onPress={save} loading={logWeight.isPending} disabled={!valid} />}
    >
      <Field
        label="Today's weight"
        value={text}
        onChangeText={setText}
        keyboardType="decimal-pad"
        suffix={weightUnit(units)}
        autoFocus
        style={{ fontSize: 28, fontWeight: '700' }}
        error={rangeError}
      />
      {loggedToday && (
        <T v="small" color="textMuted">
          You already logged today. Saving replaces that entry.
        </T>
      )}
      <InlineError error={logWeight.error} />

      {recent.length > 0 && (
        <>
          <T v="h2" style={{ marginTop: 8 }}>
            Recent
          </T>
          <WeightList entries={recent} />
        </>
      )}

      {charted.length > 1 && (
        <>
          <View style={styles.chartHead}>
            <T v="h2" style={{ flex: 1 }}>
              Your weight
            </T>
            <T v="caption" color="textMuted">
              {shortDate(charted[0].loggedOn)} – {shortDate(charted[charted.length - 1].loggedOn)}
            </T>
          </View>
          <Card>
            <LineChart values={charted.map(e => kgToDisplay(e.weightKg, units))} labels={charted.map(e => shortDate(e.loggedOn))} color={c.brand} />
          </Card>
        </>
      )}

      {older.length > 0 && (
        <>
          <T v="h2" style={{ marginTop: 8 }}>
            Older
          </T>
          <WeightList entries={older} />
        </>
      )}
      {olderLeft > 0 && (
        <Button
          title={shownOlder === 0 ? `Show older weights (${olderLeft})` : `Show more (${olderLeft})`}
          variant="secondary"
          icon="time-outline"
          onPress={() => setShownOlder(shownOlder + OLDER_PAGE)}
        />
      )}
    </Screen>
  );
}

/** Weights one under the other, newest first, with the year on any from an earlier year. */
function WeightList({ entries }: { entries: WeightLog[] }) {
  const { c } = useTheme();
  const units = useUnits();
  const year = today().slice(0, 4);
  return (
    <Card padded={false}>
      {entries.map((e, i) => (
        <View key={e.id} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
          <T style={{ flex: 1 }} color="textMuted">
            {dayLabel(e.loggedOn)}
            {e.loggedOn.slice(0, 4) !== year ? ` ${e.loggedOn.slice(0, 4)}` : ''}
          </T>
          <T v="strong" num>
            {formatWeight(e.weightKg, units)}
          </T>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  chartHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 50 },
});
