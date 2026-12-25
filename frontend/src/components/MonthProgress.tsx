import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { GoalProgress } from '@/api/types';
import { useGoalProgress } from '@/hooks/queries';
import { fromYmd, today, toYmd } from '@/lib/dates';
import { useTheme } from '@/theme';
import { FAST_LABELS } from './FastingCard';
import { T } from './T';
import { Card, ErrorState, Loading } from './ui';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** A month at a glance: which days were logged, which hit the goal, and the streaks. */
export function MonthProgress() {
  const { c } = useTheme();
  const now = fromYmd(today());
  const [offset, setOffset] = useState(0); // months back from the current one
  const first = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const to = offset === 0 ? today() : toYmd(last);
  const progress = useGoalProgress(toYmd(first), to);

  const byDate = new Map(progress.data?.days.map(d => [d.date, d]));
  const leading = (first.getDay() + 6) % 7; // weeks start on Monday
  const cells: (string | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: last.getDate() }, (_, i) => toYmd(new Date(first.getFullYear(), first.getMonth(), i + 1))),
  ];

  const arrow = (dir: 1 | -1) => {
    const disabled = dir < 0 && offset === 0;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={dir > 0 ? 'Previous month' : 'Next month'}
        hitSlop={10}
        disabled={disabled}
        onPress={() => setOffset(offset + dir)}
        style={{ opacity: disabled ? 0.3 : 1 }}
      >
        <Ionicons name={dir > 0 ? 'chevron-back' : 'chevron-forward'} size={20} color={c.text} />
      </Pressable>
    );
  };

  const s = progress.data?.summary;
  // Shown only in a month with a fast in it.
  const fasting = s?.fasting?.days ? s.fasting : null;

  return (
    <Card style={{ gap: 16 }}>
      <View style={styles.head}>
        {arrow(1)}
        <T v="strong" center style={{ flex: 1 }}>
          {MONTHS[first.getMonth()]} {first.getFullYear()}
        </T>
        {arrow(-1)}
      </View>

      {progress.isPending ? (
        <Loading shape="calendar" />
      ) : progress.isError ? (
        <ErrorState error={progress.error} onRetry={() => progress.refetch()} />
      ) : (
        <>
          <View style={styles.stats}>
            <Stat value={`${s!.daysLogged}/${s!.days}`} label="Days logged" />
            <Stat value={String(s!.daysGoalMet)} label="On goal" />
            <Stat value={String(s!.loggingStreak.current)} label={`Streak · best ${s!.loggingStreak.best}`} />
          </View>

          <View>
            <View style={styles.week}>
              {WEEKDAYS.map((d, i) => (
                <T key={i} v="caption" color="textFaint" center style={styles.cell}>
                  {d}
                </T>
              ))}
            </View>
            <View style={styles.grid}>
              {cells.map((date, i) => {
                const day = date ? byDate.get(date) : undefined;
                const fill = day?.goalMet ? c.brand : day?.fast ? c.fastSoft : day?.logged ? c.brandSoft : 'transparent';
                return (
                  <View key={i} style={styles.cell}>
                    {date && (
                      <View
                        style={[styles.day, { backgroundColor: fill, borderColor: date === today() ? c.brand : 'transparent' }]}
                        accessibilityLabel={`${date}: ${day?.goalMet ? 'on goal' : day?.fast ? 'fast day' : day?.logged ? 'logged' : 'not logged'}`}
                      >
                        <T v="caption" num style={{ color: day?.goalMet ? c.onBrand : day ? c.text : c.textFaint }}>
                          {Number(date.slice(8))}
                        </T>
                      </View>
                    )}
                    <View style={[styles.waterDot, { backgroundColor: day?.waterMet ? c.carbs : 'transparent' }]} />
                  </View>
                );
              })}
            </View>
          </View>

          <View style={styles.legend}>
            <Key color={c.brand} label="On goal" />
            <Key color={c.brandSoft} label="Logged" />
            {fasting && <Key color={c.fastSoft} label="Fast day" />}
            <Key color={c.carbs} label="Water goal" small />
          </View>

          {fasting && <FastingSummary fasting={fasting} />}
        </>
      )}
    </Card>
  );
}

/** The month's fasting: how many days, of which kinds, and how long the timed fasts lasted. */
function FastingSummary({ fasting }: { fasting: NonNullable<GoalProgress['summary']['fasting']> }) {
  const { c } = useTheme();
  const kinds = (['full', 'nirjala', 'vrat', 'intermittent'] as const)
    .filter(k => fasting.byKind[k] > 0)
    .map(k => `${fasting.byKind[k]} ${FAST_LABELS[k].title.toLowerCase()}${fasting.byKind[k] > 1 && k !== 'vrat' ? 's' : ''}`);
  return (
    <View style={[styles.fasting, { backgroundColor: c.fastSoft }]}>
      <View style={styles.fastingHead}>
        <Ionicons name="moon" size={15} color={c.fast} />
        <T v="strong" style={{ color: c.fast, flex: 1 }}>
          Fasting
        </T>
      </View>
      <View style={styles.stats}>
        <Stat value={String(fasting.days)} label={fasting.days === 1 ? 'Fast day' : 'Fast days'} />
        {fasting.averageHours !== null && <Stat value={`${fasting.averageHours} h`} label="Average timed fast" />}
        {fasting.longestHours !== null && <Stat value={`${fasting.longestHours} h`} label="Longest" />}
      </View>
      <T v="caption" color="textMuted">
        {kinds.join(' · ')}
      </T>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T v="h2" num>
        {value}
      </T>
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

function Key({ color, label, small }: { color: string; label: string; small?: boolean }) {
  const size = small ? 6 : 12;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center' },
  stats: { flexDirection: 'row', gap: 12 },
  week: { flexDirection: 'row', marginBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 3 },
  day: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  waterDot: { width: 5, height: 5, borderRadius: 2.5, marginTop: 2 },
  legend: { flexDirection: 'row', gap: 16, flexWrap: 'wrap' },
  fasting: { gap: 10, padding: 14, borderRadius: 16 },
  fastingHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
