import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { RouteLine } from '@/components/RouteLine';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, Loading } from '@/components/ui';
import { dayLabel } from '@/lib/dates';
import { formatDuration, formatKm, KINDS, kindOf, paceText } from '@/lib/run';
import { syncRuns, useRuns } from '@/lib/runs';
import { useTheme } from '@/theme';

/** The account's tracked runs, newest first. */
export default function RunHistory() {
  const { c } = useTheme();
  const { runs, loaded } = useRuns();

  // Picks up runs from another phone, and anything removed from the activity list.
  useEffect(() => {
    syncRuns();
  }, []);

  return (
    <Screen nav="back" title="Your runs, walks and rides">
      {!loaded ? (
        <Loading shape="list" />
      ) : runs.length === 0 ? (
        <>
          <Card>
            <Empty icon="map-outline" title="Nothing tracked yet" hint="Track a run, a walk or a bike ride and its route is kept in your account, ready to share." />
          </Card>
          <T v="h2" style={{ marginTop: 8 }}>
            Start tracking now
          </T>
          {/* Straight onto the map, and the countdown starts as soon as location is allowed. */}
          <View style={styles.start}>
            <Button title={KINDS.run.label} icon="walk" onPress={() => router.push({ pathname: '/run', params: { kind: 'run', go: '1' } })} style={{ flex: 1 }} />
            <Button title={KINDS.walk.label} icon="footsteps" variant="secondary" onPress={() => router.push({ pathname: '/run', params: { kind: 'walk', go: '1' } })} style={{ flex: 1 }} />
            <Button title={KINDS.ride.label} icon="bicycle" variant="secondary" onPress={() => router.push({ pathname: '/run', params: { kind: 'ride', go: '1' } })} style={{ flex: 1 }} />
          </View>
        </>
      ) : (
        <>
          <Card padded={false}>
            {runs.map((run, i) => {
              const pace = paceText(kindOf(run), run.distanceM, run.durationS);
              return (
                <Pressable
                  key={run.id}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/run/[id]', params: { id: run.id } })}
                  style={({ pressed }) => [
                    styles.row,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <RouteLine points={run.route} color={c.route} background={c.surfaceAlt} strokeWidth={2.5} style={[styles.thumb, { backgroundColor: c.surfaceAlt }]} />
                  <View style={{ flex: 1 }}>
                    <T v="strong" numberOfLines={1}>
                      {run.title}
                    </T>
                    <T v="caption" color="textMuted" num>
                      {[dayLabel(run.logDate), formatDuration(run.durationS), pace].filter(Boolean).join(' · ')}
                    </T>
                  </View>
                  <T v="label" num>
                    {formatKm(run.distanceM)}
                    <T v="caption" color="textMuted">
                      {' '}
                      km
                    </T>
                  </T>
                  <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
                </Pressable>
              );
            })}
          </Card>
          <T v="small" color="textMuted" center>
            {runs.some(r => r.unsent) ? 'Ones not sent yet are saved to your account when you are back online.' : 'Your runs, walks and rides are saved to your account.'}
          </T>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  thumb: { width: 48, height: 48, borderRadius: 12 },
  start: { flexDirection: 'row', gap: 10 },
});
