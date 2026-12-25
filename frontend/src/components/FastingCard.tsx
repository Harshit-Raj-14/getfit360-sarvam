import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Fast, FastKind } from '@/api/types';
import { useFastActions } from '@/hooks/queries';
import { clockTime, today } from '@/lib/dates';
import { confirm } from '@/lib/confirm';
import { cancelFastDone, scheduleFastDone } from '@/lib/reminders';
import { toast } from '@/lib/toast';
import { radius, useTheme } from '@/theme';
import { Button, tap } from './Button';
import { Sheet } from './Sheet';
import { T } from './T';
import { Bar, Card, Choice } from './ui';

type DayKind = Exclude<FastKind, 'intermittent'>;

/** Each kind of fast, as the user reads it. */
export const FAST_LABELS: Record<FastKind, { title: string; hint: string; icon: keyof typeof Ionicons.glyphMap }> = {
  full: { title: 'Full-day fast', hint: 'No food all day. Water and plain tea are fine.', icon: 'moon' },
  nirjala: { title: 'Nirjala fast', hint: 'No food and no water. Your water goal is set aside.', icon: 'moon-outline' },
  vrat: { title: 'Vrat', hint: 'Fruit and vrat foods only. Log what you eat as usual.', icon: 'leaf' },
  intermittent: { title: 'Timed fast', hint: 'A fasting timer, such as 16:8.', icon: 'timer' },
};

/** The lengths a timed fast can be set to, in hours. */
const PLANS = [12, 14, 16, 18, 20, 24, 36];
const DEFAULT_PLAN = 16;
/** How long ago a timed fast began, for one started before it was opened here. */
const STARTED_AGO = [0, 1, 2, 4];

/** "12h 05m" from milliseconds. */
function span(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/** Now, read again twice a minute while shown: for a timer counting up in minutes. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * Fasting for a day: a timed fast going on (with its timer), the day's fast if it has one, or
 * a way to start one. A fast counts as a logged day, so it keeps the streak going. Only today
 * offers a timer; an earlier day can still be marked as a whole day's fast.
 */
export function FastingCard({
  date,
  fast,
  activeFast,
  ate = false,
}: {
  date: string;
  fast: Fast | null | undefined;
  activeFast: Fast | null | undefined;
  /** Food has been logged on the day. */
  ate?: boolean;
}) {
  const isToday = date === today();
  // A timed fast going now belongs on today, whatever day it started on.
  const running = isToday ? activeFast : fast?.running ? fast : null;
  if (running) return <RunningFast fast={running} />;
  if (fast) return <DayFast fast={fast} ate={ate} />;
  return <StartFast date={date} />;
}

/** A timed fast going on: how long so far, against its goal, and the button to end it. */
function RunningFast({ fast }: { fast: Fast }) {
  const { c } = useTheme();
  const { end, remove } = useFastActions();
  const now = useNow();
  const started = new Date(fast.startedAt!).getTime();
  const goalMs = (fast.targetHours ?? DEFAULT_PLAN) * 3_600_000;
  const done = now - started >= goalMs;
  const goalAt = new Date(started + goalMs).toISOString();

  async function finish() {
    if (!done && !(await confirm('End your fast early?', `You have ${span(goalMs - (now - started))} to go to your ${fast.targetHours} hours.`, 'End fast'))) return;
    end.mutate(
      { id: fast.id },
      {
        onSuccess: f => {
          cancelFastDone();
          toast(`Fast ended at ${f.hours ?? 0} hours`);
        },
        onError: () => toast("The fast couldn't be ended"),
      },
    );
  }

  async function discard() {
    if (!(await confirm('Remove this fast?', 'It will be taken off the day as if it never started.', 'Remove'))) return;
    remove.mutate(fast.id, { onSuccess: () => cancelFastDone(), onError: () => toast("The fast couldn't be removed") });
  }

  return (
    <Card style={[styles.card, { backgroundColor: c.fastSoft }]}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: c.fast }]}>
          <Ionicons name="timer" size={16} color="#FFFFFF" />
        </View>
        <T v="label" style={{ flex: 1, color: c.fast }}>
          {fast.targetHours}-hour fast
        </T>
        <Pressable accessibilityRole="button" accessibilityLabel="Remove this fast" hitSlop={10} onPress={discard}>
          <Ionicons name="trash-outline" size={18} color={c.textMuted} />
        </Pressable>
      </View>

      <View>
        <T v="title" num>
          {span(now - started)}
        </T>
        <T v="caption" color="textMuted" num>
          {done ? `Goal reached at ${clockTime(goalAt)}. Well done!` : `Since ${clockTime(fast.startedAt!)} · goal at ${clockTime(goalAt)}`}
        </T>
      </View>
      <Bar value={now - started} max={goalMs} color={c.fast} height={8} />

      <Button title={done ? 'End fast' : 'End fast early'} variant={done ? 'primary' : 'secondary'} icon="stop-circle" onPress={finish} loading={end.isPending} />
    </Card>
  );
}

/** A day that was (or is) a fast: what kind, how long a timed one lasted, and a way to undo it. */
function DayFast({ fast, ate }: { fast: Fast; ate: boolean }) {
  const { c } = useTheme();
  const { remove } = useFastActions();
  const label = FAST_LABELS[fast.kind];
  const detail =
    fast.kind === 'intermittent' && fast.hours !== null
      ? `${fast.hours} hours${fast.targetHours ? ` of ${fast.targetHours}` : ''}${fast.startedAt ? ` · from ${clockTime(fast.startedAt)}` : ''}`
      : ate && (fast.kind === 'full' || fast.kind === 'nirjala')
        ? "You've logged food, so the day is judged as usual. Undo if you stopped fasting."
        : 'Counts towards your streak';

  async function undo() {
    if (!(await confirm(`Remove the ${label.title.toLowerCase()}?`, 'The day will no longer be marked as a fast.', 'Remove'))) return;
    remove.mutate(fast.id, { onError: () => toast("The fast couldn't be removed") });
  }

  return (
    <Card style={[styles.row, { backgroundColor: c.fastSoft }]}>
      <View style={[styles.icon, { backgroundColor: c.fast }]}>
        <Ionicons name={label.icon} size={16} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1 }}>
        <T v="strong" style={{ color: c.fast }}>
          {label.title}
        </T>
        <T v="caption" color="textMuted" num>
          {detail}
        </T>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove the ${label.title}`} hitSlop={10} onPress={undo} disabled={remove.isPending}>
        <T v="label" color="textMuted">
          Undo
        </T>
      </Pressable>
    </Card>
  );
}

/** A one-line way in: opens the sheet to start a timed fast or mark the day. */
function StartFast({ date }: { date: string }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const isToday = date === today();
  return (
    <>
      <Card
        onPress={() => {
          tap();
          setOpen(true);
        }}
        style={styles.row}
      >
        <View style={[styles.icon, { backgroundColor: c.fastSoft }]}>
          <Ionicons name="moon" size={16} color={c.fast} />
        </View>
        <View style={{ flex: 1 }}>
          <T v="strong">{isToday ? 'Fasting today?' : 'Was this a fast day?'}</T>
          <T v="caption" color="textMuted">
            {isToday ? 'Start a timer or mark the day. It keeps your streak going.' : 'Mark it, and it counts towards your streak.'}
          </T>
        </View>
        <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
      </Card>
      <StartFastSheet visible={open} onClose={() => setOpen(false)} date={date} />
    </>
  );
}

function StartFastSheet({ visible, onClose, date }: { visible: boolean; onClose: () => void; date: string }) {
  const { c } = useTheme();
  const { markDay, start } = useFastActions();
  const isToday = date === today();
  const [kind, setKind] = useState<FastKind>(isToday ? 'intermittent' : 'full');
  const [hours, setHours] = useState(DEFAULT_PLAN);
  const [ago, setAgo] = useState(0);
  const busy = markDay.isPending || start.isPending;
  // Only today can have a timer: the rest are a whole day's fast.
  const kinds: FastKind[] = isToday ? ['intermittent', 'full', 'nirjala', 'vrat'] : ['full', 'nirjala', 'vrat'];

  function save() {
    if (kind === 'intermittent') {
      const startedAt = new Date(Date.now() - ago * 3_600_000);
      start.mutate(
        { targetHours: hours, ...(ago ? { startedAt: startedAt.toISOString() } : {}) },
        {
          onSuccess: () => {
            scheduleFastDone(new Date(startedAt.getTime() + hours * 3_600_000), hours);
            toast(`${hours}-hour fast started`);
            onClose();
          },
          onError: () => toast("The fast couldn't be started"),
        },
      );
    } else {
      markDay.mutate(
        { kind: kind as DayKind, date },
        {
          onSuccess: () => {
            toast(`Marked as a ${FAST_LABELS[kind].title.toLowerCase()}`);
            onClose();
          },
          onError: () => toast("The day couldn't be marked"),
        },
      );
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={isToday ? 'Fasting today' : 'A fast day'}>
      <View style={{ gap: 8 }}>
        {kinds.map(k => (
          <Choice key={k} title={FAST_LABELS[k].title} subtitle={FAST_LABELS[k].hint} icon={FAST_LABELS[k].icon} selected={kind === k} onPress={() => setKind(k)} />
        ))}
      </View>

      {kind === 'intermittent' && (
        <View style={{ gap: 10, marginTop: 16 }}>
          <T v="label" color="textMuted">
            How long
          </T>
          <View style={styles.chips}>
            {PLANS.map(h => (
              <Chip key={h} label={`${h}h`} on={hours === h} onPress={() => setHours(h)} />
            ))}
          </View>
          <T v="label" color="textMuted">
            Started
          </T>
          <View style={styles.chips}>
            {STARTED_AGO.map(a => (
              <Chip key={a} label={a === 0 ? 'Now' : `${a} h ago`} on={ago === a} onPress={() => setAgo(a)} />
            ))}
          </View>
        </View>
      )}

      <Button
        title={kind === 'intermittent' ? `Start ${hours}-hour fast` : `Mark as ${FAST_LABELS[kind].title.toLowerCase()}`}
        icon={kind === 'intermittent' ? 'play' : 'moon'}
        onPress={save}
        loading={busy}
        style={{ marginTop: 20, backgroundColor: c.fast }}
      />
    </Sheet>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.chip, { backgroundColor: on ? c.fast : c.surfaceAlt }]}
    >
      <T v="label" num style={{ color: on ? '#FFFFFF' : c.text }}>
        {label}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
