import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Metric, TrendRange } from '@/api/types';
import { useUnits } from '@/auth/AuthContext';
import { tap } from '@/components/Button';
import { BarChart, LineChart } from '@/components/Charts';
import { MonthProgress } from '@/components/MonthProgress';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Loading, Segmented } from '@/components/ui';
import { useTrends, useWeights } from '@/hooks/queries';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { addDays, shortDate, today } from '@/lib/dates';
import { METRICS } from '@/lib/meals';
import { fmt, kgToDisplay, weightUnit } from '@/lib/units';
import { useTheme } from '@/theme';

/** What this screen shows, so that it is brought up to date when it is come back to. */
const PROGRESS_SHOWS = ['dashboard', 'weight'];

const RANGES: { value: TrendRange; label: string }[] = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
];

export default function Progress() {
  const { c } = useTheme();
  const units = useUnits();
  const [metric, setMetric] = useState<Metric>('calories');
  const [range, setRange] = useState<TrendRange>('7d');
  const trends = useTrends(metric, range);
  useRefreshOnFocus(PROGRESS_SHOWS);
  const weights = useWeights(addDays(today(), -90));
  const meta = METRICS.find(m => m.value === metric)!;

  const refetch = () => {
    trends.refetch();
    weights.refetch();
  };

  const logs = weights.data ?? [];
  const latest = logs[logs.length - 1];
  const change = logs.length > 1 ? latest.weightKg - logs[0].weightKg : null;

  return (
    <Screen nav="back" title="Progress" onRefresh={refetch} refreshing={trends.isRefetching}>

      <Segmented options={RANGES} value={range} onChange={setRange} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chips}>
        {METRICS.map(m => {
          const active = m.value === metric;
          return (
            <Pressable
              key={m.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                tap();
                setMetric(m.value);
              }}
              style={[styles.chip, { backgroundColor: active ? c.text : c.surface }]}
            >
              <T v="label" color={active ? 'bg' : 'textMuted'}>
                {m.label}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>

      <Card style={{ gap: 16 }}>
        {trends.isPending ? (
          <Loading shape="chart" />
        ) : trends.isError ? (
          <ErrorState error={trends.error} onRetry={() => trends.refetch()} />
        ) : (
          <>
            <View style={styles.stats}>
              <View>
                <T v="caption" color="textMuted">
                  Daily average
                </T>
                <T v="title" num>
                  {fmt(trends.data.average)}
                  <T v="small" color="textMuted">
                    {' '}
                    {meta.unit}
                  </T>
                </T>
              </View>
              {trends.data.target !== null && (
                <View style={{ alignItems: 'flex-end' }}>
                  <T v="caption" color="textMuted">
                    Target
                  </T>
                  <T v="h2" num color="textMuted">
                    {fmt(trends.data.target)}
                  </T>
                </View>
              )}
            </View>
            <BarChart
              values={trends.data.series.map(p => p.value)}
              labels={trends.data.series.map(p => shortDate(p.date))}
              target={trends.data.target}
              color={c[meta.color]}
            />
          </>
        )}
      </Card>

      {/* The streak itself is a tap away on the flame in the header, on every tab. */}
      <View style={styles.sectionHead}>
        <T v="h2" style={{ flex: 1 }}>
          Goal tracking
        </T>
      </View>
      <MonthProgress />

      <View style={styles.sectionHead}>
        <T v="h2" style={{ flex: 1 }}>
          Weight
        </T>
      </View>

      <Card style={{ gap: 16 }}>
        {weights.isPending ? (
          <Loading shape="chart" />
        ) : weights.isError ? (
          <ErrorState error={weights.error} onRetry={() => weights.refetch()} />
        ) : logs.length === 0 ? (
          <Empty icon="scale-outline" title="No weight logged yet" hint="Log it from your profile, under Log weight, to see how it changes over time." />
        ) : (
          <>
            <View style={styles.stats}>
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
                  <T v="caption" color="textMuted">
                    Last 90 days
                  </T>
                  <T v="h2" num color="textMuted">
                    {change > 0 ? '+' : change < 0 ? '−' : ''}
                    {Math.abs(kgToDisplay(change, units))} {weightUnit(units)}
                  </T>
                </View>
              )}
            </View>
            <LineChart
              values={logs.map(l => kgToDisplay(l.weightKg, units))}
              labels={logs.map(l => shortDate(l.loggedOn))}
              color={c.brand}
            />
          </>
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Lets the chip row scroll edge to edge past the screen padding.
  chipScroll: { marginHorizontal: -20, flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 20 },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
});
