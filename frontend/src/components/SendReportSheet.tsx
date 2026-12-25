import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ApiError, errorMessage } from '@/api/errors';
import { useAuth } from '@/auth/AuthContext';
import { useShareActions, useSharePeople } from '@/hooks/queries';
import { dayLabel, longDate, today } from '@/lib/dates';
import { radius, useTheme } from '@/theme';
import { Button, tap } from './Button';
import { MonthCalendar } from './MonthCalendar';
import { Sheet } from './Sheet';
import { T } from './T';
import { Field, InlineError } from './ui';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The day whose report is being sent. Left out where the user picks the day here (today to begin with). */
  date?: string;
  /** Already known who it is for: they are selected to begin with. */
  to?: string | null;
}

/** How one go at sharing ended: the names of the people it reached, and why it did not reach the others. */
interface Outcome {
  reached: string[];
  failed: { username: string; reason: string }[];
  /** It stopped part way, for a reason that is not about one person: who was left, and why. */
  stopped?: { left: string[]; reason: string };
}

/** What the server says about one person, rather than about the day or the sender. */
const ABOUT_THE_PERSON = ['USER_NOT_FOUND', 'OWN_USERNAME'];

/** Usernames are not case sensitive. */
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const has = (list: string[], name: string) => list.some(n => same(n, name));

/** "Asha", "Asha and Ravi", "Asha, Ravi and Meera". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * Sends a day's report to other users of the app, several at once: they are picked from the
 * people reports have gone to or come from before, or added by username. It says so plainly
 * when nobody has a username, and confirms who it reached. What is sent is the report itself,
 * not a picture of it: the other person's phone draws it the way this one does. They find it
 * under "Shared reports" and are told by a notification.
 */
export function SendReportSheet({ visible, onClose, date, to }: Props) {
  const { c } = useTheme();
  const { send, find } = useShareActions();
  const mine = useAuth().profile?.username;
  /** What is in the box, not yet added to the row. */
  const [username, setUsername] = useState('');
  /** Usernames put in the row here: the one this was opened for, and any typed in. */
  const [added, setAdded] = useState<string[]>(to ? [to] : []);
  /** Everyone the report goes to, by username. */
  const [selected, setSelected] = useState<string[]>(to ? [to] : []);
  /** The day chosen here, when the screen that opened the sheet did not fix one. */
  const [picked, setPicked] = useState(today);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  /** Why nothing could be sent at all: nothing logged on the day, the day's limit, no connection. */
  const [failure, setFailure] = useState<unknown>(null);
  /** A typed username being looked up, before it is let into the row. */
  const [checking, setChecking] = useState(false);
  /** Why the username in the box cannot be sent to. */
  const [notFound, setNotFound] = useState<string | null>(null);
  const typed = username.trim().replace(/^@/, '');
  /** A name still in the box is sent to as well, so one username needs no extra tap. Not one already found to be nobody's. */
  const waiting = !!typed && !notFound && !has(selected, typed);
  const everyone = waiting ? [...selected, typed] : selected;
  const day = date ?? picked;

  function start() {
    setUsername('');
    setAdded(to ? [to] : []);
    setSelected(to ? [to] : []);
    setOutcome(null);
    setFailure(null);
    setNotFound(null);
  }

  function close() {
    onClose();
    start();
    setChoosing(false);
  }

  function toggle(name: string) {
    setSelected(list => (has(list, name) ? list.filter(n => !same(n, name)) : [...list, name]));
  }

  /**
   * Lets the username in the box into the row, ticked, once it is known to be somebody's. A
   * wrong one is said under the box there and then, not after the report has been sent.
   */
  async function admit() {
    if (!typed) return true;
    if (!has(selected, typed)) {
      setChecking(true);
      let why: string | null = null;
      if (mine && same(mine, typed)) why = 'That is your own username. Enter someone else’s';
      else {
        try {
          const found = await find.mutateAsync(typed);
          if (!found.valid || found.available) why = 'No one has that username. Please enter a valid username';
        } catch (error) {
          why = errorMessage(error);
        }
      }
      setChecking(false);
      if (why) {
        setNotFound(why);
        return false;
      }
    }
    setAdded(list => (has(list, typed) ? list : [typed, ...list]));
    setSelected(list => (has(list, typed) ? list : [...list, typed]));
    setUsername('');
    return true;
  }

  async function submit() {
    if (everyone.length === 0 || busy || checking) return;
    setFailure(null);
    // A name still in the box is checked like one that is added, and joins the row. One already
    // refused stays in the box with its reason, and the report goes to the people picked.
    if (waiting && !(await admit())) return;
    setBusy(true);
    const result: Outcome = { reached: [], failed: [] };
    let general: unknown = null;
    // One after another, and on past a wrong username: it does not stop the rest.
    for (let i = 0; i < everyone.length; i++) {
      const name = everyone[i];
      try {
        const sent = await send.mutateAsync({ username: name, date: day });
        result.reached.push(sent.to.name);
      } catch (error) {
        if (error instanceof ApiError && ABOUT_THE_PERSON.includes(error.code)) {
          result.failed.push({ username: name, reason: errorMessage(error) });
          continue;
        }
        // Not about this person, so it would be the same for the others: said once, not once each.
        general = error;
        result.stopped = { left: everyone.slice(i), reason: errorMessage(error) };
        break;
      }
    }
    setBusy(false);
    // Nothing went and nobody was refused: back on the form with everyone still picked, to change the day or try again.
    if (general && result.reached.length === 0 && result.failed.length === 0) setFailure(general);
    else setOutcome(result);
  }

  const title = !outcome ? 'Share in GetFit 360' : outcome.reached.length > 0 ? 'Report shared' : 'Report not shared';

  return (
    <Sheet visible={visible} onClose={close} title={title}>
      {outcome ? (
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
          {outcome.reached.length > 0 && (
            <>
              <Ionicons name="checkmark-circle" size={56} color={c.brand} />
              <T v="h2" center>
                Shared with {listed(outcome.reached)}
              </T>
              <T color="textMuted" center>
                {outcome.reached.length > 1 ? 'They will each get a notification' : 'They will get a notification'}, and find your report for{' '}
                {longDate(day)} under Shared reports.
              </T>
            </>
          )}
          {(outcome.failed.length > 0 || outcome.stopped) && (
            <View style={{ alignSelf: 'stretch', gap: 8 }}>
              {outcome.failed.map(f => (
                <InlineError key={f.username} error={`@${f.username}: ${f.reason}`} />
              ))}
              {outcome.stopped && <InlineError error={`Not sent to ${listed(outcome.stopped.left.map(n => `@${n}`))}: ${outcome.stopped.reason}`} />}
            </View>
          )}
          <Button title="Done" onPress={close} style={{ alignSelf: 'stretch' }} />
          <Button title="Share with someone else" variant="ghost" small onPress={start} />
        </View>
      ) : (
        <>
          <T color="textMuted">They see your whole report in their app, the same way you see it in yours.</T>

          {/* Which day: fixed by the screen that opened this, or chosen here. */}
          {date === undefined && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Report for ${longDate(day)}. Change the day`}
                onPress={() => {
                  tap();
                  setChoosing(open => !open);
                }}
                style={[styles.day, { backgroundColor: c.surfaceAlt }]}
              >
                <Ionicons name="calendar-outline" size={18} color={c.brand} />
                <T style={{ flex: 1 }}>
                  Report for <T v="strong">{dayLabel(day)}</T>
                </T>
                <Ionicons name={choosing ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} />
              </Pressable>
              {choosing && (
                <MonthCalendar
                  selected={day}
                  onPick={next => {
                    setPicked(next);
                    setChoosing(false);
                    setFailure(null);
                  }}
                />
              )}
            </>
          )}

          <People added={added} selected={selected} onToggle={toggle} />

          {/* The label sits above the row, not in the box's own column, so it keeps the full width. */}
          <T v="label" color="textMuted" style={styles.addLabel}>
            Someone else? Add their username
          </T>
          <View style={styles.add}>
            <View style={styles.addBox}>
              <Field
                accessibilityLabel="Someone else? Add their username"
                value={username}
                onChangeText={text => {
                  setUsername(text);
                  setNotFound(null);
                }}
                placeholder="e.g. rahul_17"
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus={!to}
                returnKeyType="next"
                // The keyboard stays up, ready for the next username.
                blurOnSubmit={false}
                onSubmitEditing={admit}
              />
            </View>
            <Button title="Add" variant="secondary" small onPress={admit} loading={checking} disabled={!typed || busy} style={styles.addButton} />
          </View>
          {notFound && <InlineError error={notFound} />}

          <InlineError error={failure} />
          <Button
            title={everyone.length > 1 ? `Share with ${everyone.length} people` : 'Share report'}
            icon="paper-plane-outline"
            onPress={submit}
            loading={busy}
            disabled={everyone.length === 0 || checking}
          />
        </>
      )}
    </Sheet>
  );
}

/**
 * The row to pick from: usernames added here first, then everyone a report has gone to or come
 * from, newest first. Nothing when there is nobody yet.
 */
function People({ added, selected, onToggle }: { added: string[]; selected: string[]; onToggle: (username: string) => void }) {
  const sent = useSharePeople('out');
  const received = useSharePeople('in');

  const known = [...(sent.data?.people ?? []), ...(received.data?.people ?? [])].sort((a, b) => b.latestAt.localeCompare(a.latestAt));
  const faces: { username: string; name: string }[] = added.map(name => ({ username: name, name }));
  for (const p of known) {
    const name = p.user.username;
    // Someone on both lists, or typed in as well, shows once.
    if (name && !faces.some(f => same(f.username, name))) faces.push({ username: name, name: p.user.name });
  }
  if (faces.length === 0) return null;

  return (
    <View style={{ gap: 6 }}>
      <T v="label" color="textMuted">
        Send to
      </T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.faces}>
        {faces.map(f => (
          <Face key={f.username.toLowerCase()} name={f.name} on={has(selected, f.username)} onPress={() => onToggle(f.username)} />
        ))}
      </ScrollView>
    </View>
  );
}

/** One person: a round face with their initial and their name underneath. Filled in, with a tick, when selected. */
function Face({ name, on, onPress }: { name: string; on: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={name}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.face, pressed && { opacity: 0.6 }]}
    >
      <View style={[styles.avatar, { backgroundColor: on ? c.brand : c.brandSoft }]}>
        <T v="strong" style={{ color: on ? c.onBrand : c.brand }}>
          {name.trim().charAt(0).toUpperCase() || '?'}
        </T>
        {on && (
          <View style={[styles.tick, { backgroundColor: c.surface }]}>
            <Ionicons name="checkmark-circle" size={18} color={c.brand} />
          </View>
        )}
      </View>
      <T v="caption" color={on ? 'brand' : 'textMuted'} center numberOfLines={1} style={{ alignSelf: 'stretch' }}>
        {name}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  day: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, height: 48, borderRadius: radius.md },
  faces: { gap: 10, paddingVertical: 2 },
  face: { width: 64, alignItems: 'center', gap: 4 },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  tick: { position: 'absolute', right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  // Pulled up to the box it names: the sheet spaces its parts wider than a label wants.
  addLabel: { marginBottom: -8 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addBox: { flex: 1, minWidth: 0 },
  // A set width: a button's title grows to fill it, so left to itself in a row it takes the whole row and the box is left with none.
  addButton: { width: 84, minHeight: 52, paddingHorizontal: 0 },
});
