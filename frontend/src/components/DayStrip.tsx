import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useGoalProgress } from '@/hooks/queries';
import { addDays, fromYmd, longDate, today } from '@/lib/dates';
import { radius, useTheme } from '@/theme';
import { tap } from './Button';
import { DayFlame } from './DayFlame';
import { T } from './T';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAYS = 7;
/** The flame a logged day's number sits in. */
const FLAME = 38;

/**
 * Seven days to step back through, one tile each, ending on today. There is nothing to
 * see in days still to come, so none are shown. Once the chosen day is more than a week
 * back, the strip moves with it and keeps it in the middle. A day with a meal logged has
 * its number inside a flame.
 */
export function DayStrip({ date, onPick }: { date: string; onPick: (date: string) => void }) {
  const { c } = useTheme();
  const now = today();
  const centred = addDays(date, 3);
  const last = date >= addDays(now, 1 - DAYS) || centred > now ? now : centred;
  const progress = useGoalProgress(addDays(last, 1 - DAYS), last);
  const logged = new Set(progress.data?.days.filter(d => d.logged).map(d => d.date));
  // A fast day counts as logged too, and its flame is violet.
  const fasted = new Set(progress.data?.days.filter(d => d.fast).map(d => d.date));

  return (
    <View style={styles.strip}>
      {Array.from({ length: DAYS }, (_, i) => {
        const ymd = addDays(last, i + 1 - DAYS);
        const selected = ymd === date;
        return (
          <Pressable
            key={ymd}
            accessibilityRole="button"
            accessibilityLabel={`${longDate(ymd)}${fasted.has(ymd) ? ', fast day' : logged.has(ymd) ? ', logged' : ''}`}
            accessibilityState={{ selected }}
            onPress={() => {
              tap();
              onPick(ymd);
            }}
            // The chosen day is a soft green with a green edge, not solid green: its flame keeps its fire colours on it.
            style={[styles.day, { backgroundColor: selected ? c.brandSoft : c.surface, borderColor: selected || ymd === now ? c.brand : c.border }]}
          >
            <T v="caption" style={{ color: selected ? c.brand : c.textMuted }}>
              {WEEKDAYS[fromYmd(ymd).getDay()]}
            </T>
            {/* A logged day's number sits inside its flame. Every tile keeps the flame's height, so they all line up. */}
            <View style={styles.number}>
              {logged.has(ymd) ? (
                <DayFlame size={FLAME} day={fromYmd(ymd).getDate()} fasting={fasted.has(ymd)} />
              ) : (
                <T v="strong" num style={{ color: selected ? c.brand : c.text }}>
                  {fromYmd(ymd).getDate()}
                </T>
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, alignItems: 'center', gap: 1, paddingVertical: 8, borderRadius: radius.sm, borderWidth: 1.5 },
  number: { height: FLAME, alignItems: 'center', justifyContent: 'center' },
});
