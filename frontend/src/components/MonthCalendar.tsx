import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { addDays, fromYmd, longDate, today, toYmd } from '@/lib/dates';
import { useTheme } from '@/theme';
import { tap } from './Button';
import { T } from './T';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface Props {
  /** The day picked now. */
  selected?: string | null;
  onPick: (date: string) => void;
  /** Days that have something to show: they carry a dot. */
  marked?: ReadonlySet<string>;
  /** Only marked days can be picked; the others are dimmed. */
  onlyMarked?: boolean;
}

/**
 * A month to pick a day from, with arrows to go back month by month. Days still to come
 * cannot be picked. Opens on the month of the selected day, or this month.
 */
export function MonthCalendar({ selected, onPick, marked, onlyMarked }: Props) {
  const { c } = useTheme();
  const now = today();
  // The first day of the month on screen.
  const [month, setMonth] = useState(() => `${(selected ?? now).slice(0, 7)}-01`);
  const first = fromYmd(month);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  // Monday first: how many empty places come before the 1st.
  const lead = (first.getDay() + 6) % 7;
  const isThisMonth = month.slice(0, 7) === now.slice(0, 7);

  const move = (by: 1 | -1) => {
    tap();
    setMonth(toYmd(new Date(first.getFullYear(), first.getMonth() + by, 1)));
  };

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.head}>
        <Arrow icon="chevron-back" label="Previous month" onPress={() => move(-1)} />
        <T v="strong" center style={{ flex: 1 }}>
          {MONTHS[first.getMonth()]} {first.getFullYear()}
        </T>
        <Arrow icon="chevron-forward" label="Next month" disabled={isThisMonth} onPress={() => move(1)} />
      </View>
      <View style={styles.week}>
        {WEEKDAYS.map((d, i) => (
          <T key={i} v="caption" color="textFaint" center style={styles.cell}>
            {d}
          </T>
        ))}
      </View>
      <View style={styles.grid}>
        {Array.from({ length: lead }, (_, i) => (
          <View key={`lead-${i}`} style={styles.cell} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const ymd = addDays(month, i);
          const has = marked?.has(ymd) ?? false;
          const off = ymd > now || (onlyMarked && !has);
          const on = ymd === selected;
          return (
            <Pressable
              key={ymd}
              accessibilityRole="button"
              accessibilityLabel={`${longDate(ymd)}${has ? ', has a report' : ''}`}
              accessibilityState={{ selected: on, disabled: off }}
              disabled={off}
              onPress={() => {
                tap();
                onPick(ymd);
              }}
              style={styles.cell}
            >
              <View style={[styles.day, on && { backgroundColor: c.brand }, !on && ymd === now && { borderWidth: 1, borderColor: c.brand }]}>
                <T v="small" num style={{ color: on ? c.onBrand : c.text, opacity: off ? 0.3 : 1 }}>
                  {i + 1}
                </T>
              </View>
              <View style={[styles.dot, has && { backgroundColor: on ? c.text : c.brand }]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Arrow({ icon, label, disabled, onPress }: { icon: 'chevron-back' | 'chevron-forward'; label: string; disabled?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      hitSlop={10}
      onPress={onPress}
      style={[styles.arrow, { backgroundColor: c.surfaceAlt, opacity: disabled ? 0.35 : 1 }]}
    >
      <Ionicons name={icon} size={18} color={c.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  arrow: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  // Seven across.
  cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 3, gap: 2 },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
});
