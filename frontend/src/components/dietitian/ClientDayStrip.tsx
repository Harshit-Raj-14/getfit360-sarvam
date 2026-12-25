import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { tap } from '@/components/Button';
import { T } from '@/components/T';
import { useClientProgress } from '@/hooks/dietitian';
import { addDays, fromYmd, longDate, today } from '@/lib/dates';
import { radius, useTheme } from '@/theme';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAYS = 7;

/**
 * A client's last seven days, one tile each, ending on today: the same strip the client has
 * in their own diary, with the flames taken from the client's days and not the dietitian's.
 * Once the chosen day is more than a week back, the strip moves with it and keeps it in the middle.
 */
export const ClientDayStrip = React.memo(function ClientDayStrip({
  clientId,
  date,
  onPick,
}: {
  clientId: string;
  date: string;
  onPick: (date: string) => void;
}) {
  const { c } = useTheme();
  const now = today();
  const centred = addDays(date, 3);
  const last = date >= addDays(now, 1 - DAYS) || centred > now ? now : centred;
  const progress = useClientProgress(clientId, addDays(last, 1 - DAYS), last);
  const logged = new Set(progress.data?.days.filter(d => d.logged).map(d => d.date));

  return (
    <View style={styles.strip}>
      {Array.from({ length: DAYS }, (_, i) => {
        const ymd = addDays(last, i + 1 - DAYS);
        const selected = ymd === date;
        return (
          <Pressable
            key={ymd}
            accessibilityRole="button"
            accessibilityLabel={`${longDate(ymd)}${logged.has(ymd) ? ', logged' : ''}`}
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
            <T v="strong" num style={{ color: selected ? c.brand : c.text }}>
              {fromYmd(ymd).getDate()}
            </T>
            {/* The space is kept on days without one, so every tile is the same height. */}
            <View style={styles.flame}>{logged.has(ymd) && <Ionicons name="flame" size={13} color={c.fire} />}</View>
          </Pressable>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, alignItems: 'center', gap: 1, paddingVertical: 8, borderRadius: radius.sm, borderWidth: 1.5 },
  flame: { height: 14, justifyContent: 'center' },
});
