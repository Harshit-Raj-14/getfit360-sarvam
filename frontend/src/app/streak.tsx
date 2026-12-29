import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ProgressDay } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { DayFlame } from '@/components/DayFlame';
import { startLog } from '@/components/DayParts';
import { LiveFlame } from '@/components/LiveFlame';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, ErrorState, Loading } from '@/components/ui';
import { useDay, useGoalProgress } from '@/hooks/queries';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { type Language, useLanguage } from '@/i18n';
import { addDays, fromYmd, shortDate, today, toYmd } from '@/lib/dates';
import { useTheme } from '@/theme';

/** What this screen shows, so that it is brought up to date when it is come back to. */
const STREAK_SHOWS = ['dashboard', 'goals'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The month in the app's language, or in English when the phone does not know it. */
function monthName(date: Date, language: Language): string {
  try {
    // Phones know Odia as "or", Sarvam as "od".
    return new Intl.DateTimeFormat(language === 'od-IN' ? 'or-IN' : language, { month: 'long' }).format(date);
  } catch {
    return MONTHS[date.getMonth()];
  }
}
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** "1 day", "4 days". */
const inDays = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** The longest run of logged days in a list of consecutive days. */
function longestRun(days: ProgressDay[]): number {
  let best = 0;
  let run = 0;
  for (const d of days) {
    run = d.logged ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** The logging streak on a calendar: a flame on every logged day, and a band joining the days of the current run. */
export default function Streak() {
  const language = useLanguage();
  const { c } = useTheme();
  const todayYmd = today();
  const now = fromYmd(todayYmd);
  const [offset, setOffset] = useState(0); // months back from the current one
  const first = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const before = new Date(first.getFullYear(), first.getMonth() - 1, 1);
  const firstYmd = toYmd(first);
  const lastYmd = toYmd(last);
  const from = toYmd(before);
  const to = offset === 0 ? todayYmd : lastYmd;

  const day = useDay(todayYmd);
  // The month before comes along too, so a run that crosses the month start is counted whole.
  const progress = useGoalProgress(from, to);
  useRefreshOnFocus(STREAK_SHOWS);

  // The streak is counted the way the server counts it: logged days in a row ending today,
  // or ending yesterday while today has no meal or fast yet.
  const streak = day.data?.streak ?? 0;
  const todayLogged = (day.data?.meals.length ?? 0) > 0 || !!day.data?.fast;
  const serverToday = day.data?.date ?? todayYmd;
  const end = todayLogged ? serverToday : addDays(serverToday, -1);
  const start = addDays(end, -(streak - 1));
  const inStreak = (date: string) => streak > 0 && date >= start && date <= end;

  const days = progress.data?.days ?? [];
  const byDate = new Map(days.map(d => [d.date, d]));
  const monthKey = firstYmd.slice(0, 7);
  const loggedThisMonth = days.filter(d => d.logged && d.date.startsWith(monthKey)).length;
  const daysSoFar = offset === 0 ? now.getDate() : last.getDate();
  // A current run that reaches into these months may have started before them.
  const best = Math.max(longestRun(days), streak > 0 && end >= from && start <= to ? streak : 0);
  // The server keeps the longest run ever; an answer saved before it did only has these two months.
  const longest = Math.max(day.data?.longestStreak ?? best, streak);

  const leading = (first.getDay() + 6) % 7; // weeks start on Monday
  const cells: (string | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: last.getDate() }, (_, i) => toYmd(new Date(first.getFullYear(), first.getMonth(), i + 1))),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));

  const refetch = () => {
    day.refetch();
    progress.refetch();
  };

  const arrow = (dir: 1 | -1) => {
    const disabled = dir < 0 && offset === 0;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={dir > 0 ? 'Previous month' : 'Next month'}
        accessibilityState={{ disabled }}
        hitSlop={10}
        disabled={disabled}
        onPress={() => {
          tap();
          setOffset(offset + dir);
        }}
        style={[styles.arrow, { backgroundColor: c.surfaceAlt, opacity: disabled ? 0.3 : 1 }]}
      >
        <Ionicons name={dir > 0 ? 'chevron-back' : 'chevron-forward'} size={20} color={c.text} />
      </Pressable>
    );
  };

  return (
    <Screen nav="back" title="Your streak" onRefresh={refetch} refreshing={day.isRefetching || progress.isRefetching}>
      {day.isPending ? (
        <Loading shape="detail" />
      ) : day.isError ? (
        <ErrorState error={day.error} onRetry={() => day.refetch()} />
      ) : (
        <>
          <Card style={styles.hero}>
            {/* A warm wash over the card while there is a streak to show off. */}
            {streak > 0 && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.fire, opacity: 0.09 }]} />}
            {streak > 0 ? (
              <LiveFlame size={92} />
            ) : (
              <View style={[styles.flame, { backgroundColor: c.surfaceAlt }]}>
                <Ionicons name="flame-outline" size={42} color={c.textFaint} />
              </View>
            )}
            <View style={{ flex: 1, gap: 12 }}>
              <View>
                <T v="caption" color="textMuted" style={styles.eyebrow}>
                  CURRENT STREAK
                </T>
                {/* One line, the width of the column: the number, then its unit. */}
                <T v="display" num style={{ color: streak > 0 ? c.fire : c.textMuted }}>
                  {streak}
                  <T v="h2" color={streak > 0 ? 'text' : 'textMuted'}>
                    {streak === 1 ? '  day' : '  days'}
                  </T>
                </T>
              </View>
              <View style={[styles.longest, { backgroundColor: c.surface, borderColor: c.border }]}>
                <Ionicons name="trophy" size={15} color={c.fat} />
                <T v="label" color="textMuted" style={{ flex: 1 }} num numberOfLines={1}>
                  Longest streak{'  '}
                  <T v="label" num>
                    {inDays(longest)}
                  </T>
                </T>
              </View>
              {!todayLogged && <Button title="Log a meal" small icon="add" onPress={() => startLog()} style={{ alignSelf: 'flex-start' }} />}
            </View>
          </Card>

          <Card style={styles.calendar}>
            <View style={styles.head}>
              {arrow(1)}
              <T v="strong" center style={{ flex: 1 }}>
                {monthName(first, language)} {first.getFullYear()}
              </T>
              {arrow(-1)}
            </View>

            {progress.isPending ? (
              <Loading shape="calendar" />
            ) : progress.isError ? (
              <ErrorState error={progress.error} onRetry={() => progress.refetch()} />
            ) : (
              <>
                <View>
                  <View style={styles.week}>
                    {WEEKDAYS.map((d, i) => (
                      <T key={i} v="caption" color="textFaint" center style={styles.cell}>
                        {d}
                      </T>
                    ))}
                  </View>
                  {weeks.map((week, w) => (
                    <View key={w} style={styles.week}>
                      {week.map((date, col) => {
                        if (!date) return <View key={col} style={styles.cell} />;
                        const on = inStreak(date);
                        // A streak day is a logged day, whatever the month's data says.
                        const logged = on || byDate.get(date)?.logged === true;
                        // A fast counts as a logged day; its flame is violet.
                        const fasted = !!byDate.get(date)?.fast;
                        const isToday = date === todayYmd;
                        const future = date > todayYmd;
                        // Each streak day's box is filled, and joined to the next one along the week
                        // by a strip behind them; the run or the row ending leaves the box's own corners.
                        const startCap = date === start || col === 0 || date === firstYmd;
                        const endCap = date === end || col === 6 || date === lastYmd;
                        return (
                          // A day that has been opens its report; one still to come has nothing to show.
                          <Pressable
                            key={col}
                            style={({ pressed }) => [styles.cell, future && { opacity: 0.35 }, pressed && { opacity: 0.6 }]}
                            disabled={future}
                            accessibilityRole={future ? undefined : 'button'}
                            accessibilityHint={future ? undefined : 'Opens the report for this day'}
                            onPress={() => {
                              tap();
                              router.push({ pathname: '/report', params: { date } });
                            }}
                            accessibilityLabel={`${shortDate(date)}${isToday ? ', today' : ''}: ${
                              `${fasted ? 'fast day, ' : ''}${on ? 'in your current streak' : logged ? 'logged' : future ? 'still to come' : 'not logged'}`
                            }`}
                          >
                            {on && !startCap && <View style={[styles.band, styles.bandBefore, { backgroundColor: c.brandSoft }]} />}
                            {on && !endCap && <View style={[styles.band, styles.bandAfter, { backgroundColor: c.brandSoft }]} />}
                            <View style={[styles.day, { borderColor: isToday ? c.brand : 'transparent' }, on && { backgroundColor: c.brandSoft }]}>
                              {/* A logged day's number sits inside its flame, as on the diary's day strip. */}
                              {logged ? (
                                <DayFlame size={44} day={Number(date.slice(8))} fasting={fasted} />
                              ) : (
                                <T v="label" num color={future ? 'textFaint' : 'textMuted'}>
                                  {Number(date.slice(8))}
                                </T>
                              )}
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>

                <View style={styles.legend}>
                  <View style={styles.key}>
                    <DayFlame size={16} />
                    <T v="caption" color="textMuted" style={styles.keyLabel}>
                      Logged
                    </T>
                  </View>
                  <View style={styles.key}>
                    <DayFlame size={16} fasting />
                    <T v="caption" color="textMuted" style={styles.keyLabel}>
                      Fast day
                    </T>
                  </View>
                  <View style={styles.key}>
                    <View style={[styles.keyBand, { backgroundColor: c.brandSoft }]} />
                    <T v="caption" color="textMuted" style={styles.keyLabel}>
                      Current streak
                    </T>
                  </View>
                  <View style={styles.key}>
                    <View style={[styles.keyToday, { borderColor: c.brand }]} />
                    <T v="caption" color="textMuted" style={styles.keyLabel}>
                      Today
                    </T>
                  </View>
                </View>

                <View style={[styles.stats, { borderTopColor: c.border }]}>
                  <Stat value={`${loggedThisMonth}/${daysSoFar}`} label="Days logged" />
                </View>
              </>
            )}
          </Card>
        </>
      )}
    </Screen>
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

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingVertical: 22, overflow: 'hidden' },
  flame: { width: 92, height: 92, borderRadius: 46, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { letterSpacing: 1.2 },
  longest: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 36, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  // Less padding at the sides than other cards, so the days can be as wide as the screen allows.
  calendar: { gap: 16, paddingHorizontal: 10 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
  arrow: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 3 },
  band: { position: 'absolute', top: 3, bottom: 3 },
  // From the edge of the cell to its middle, where the day's box takes over. It starts a pixel
  // past the edge, so the next cell's band overlaps it: a column is a seventh of the width, its
  // edge falls between pixels, and bands meeting exactly there left a white hairline.
  bandBefore: { left: -1, right: '50%' },
  bandAfter: { left: '50%', right: -1 },
  // As wide as its column, less a little air either side.
  day: { alignSelf: 'stretch', marginHorizontal: 2, height: 58, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', gap: 2 },
  legend: { flexDirection: 'row', gap: 16, flexWrap: 'wrap', paddingHorizontal: 6 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // Room to spare after the word: Android can measure a label short and clip its last letter.
  keyLabel: { paddingRight: 10 },
  keyBand: { width: 20, height: 12, borderRadius: 4 },
  keyToday: { width: 12, height: 12, borderRadius: 4, borderWidth: 1.5 },
  stats: { flexDirection: 'row', gap: 12, paddingTop: 16, marginHorizontal: 6, borderTopWidth: StyleSheet.hairlineWidth },
});
