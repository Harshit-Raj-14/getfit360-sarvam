import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useUsernameCheck } from '@/hooks/queries';
import { cleanUsername, USERNAME_MAX, usernameProblem } from '@/lib/username';
import { useTheme } from '@/theme';
import { tap } from './Button';
import { T } from './T';
import { Field } from './ui';

/** How long typing must pause before the server is asked whether the name is free. */
const PAUSE_MS = 400;

interface Props {
  value: string;
  onChange: (username: string) => void;
  /** Told whenever the answer changes: true once the name follows the rules and is free. */
  onOk: (ok: boolean) => void;
  /** The name the user already has: it needs no check and is always fine. */
  current?: string | null;
}

/**
 * The box for choosing a username. It only lets in the characters a username may have, says
 * under the box whether the name is free, and offers names close to it that are; tapping
 * one fills it in.
 */
export function UsernameField({ value, onChange, onOk, current }: Props) {
  const { c } = useTheme();
  // What the server is asked about: the typed name once typing has paused.
  const [asked, setAsked] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setAsked(value), PAUSE_MS);
    return () => clearTimeout(t);
  }, [value]);

  const unchanged = !!current && value.trim().toLowerCase() === current.toLowerCase();
  const problem = usernameProblem(value);
  const check = useUsernameCheck(asked, problem === null && !unchanged);
  // An answer counts only for the name on screen, not the one typed a moment ago.
  const answer = asked === value && check.data?.username === value.trim() ? check.data : undefined;
  const waiting = problem === null && !unchanged && !answer && !check.isError;
  const ok = unchanged || (problem === null && answer?.available === true);

  useEffect(() => {
    onOk(ok);
  }, [ok, onOk]);

  const status: { text: string; color: 'brand' | 'danger' | 'textMuted'; icon?: keyof typeof Ionicons.glyphMap } =
    value === ''
      ? { text: 'Letters, numbers and _ # @ - only. Capital letters make no difference.', color: 'textMuted' }
      : problem
        ? { text: problem, color: 'danger', icon: 'alert-circle' }
        : unchanged
          ? { text: 'This is your username', color: 'brand', icon: 'checkmark-circle' }
          : check.isError
            ? { text: "Couldn't check this name. Check your connection.", color: 'danger', icon: 'alert-circle' }
            : !answer
              ? { text: 'Checking…', color: 'textMuted' }
              : answer.available
                ? { text: `${answer.username} is available`, color: 'brand', icon: 'checkmark-circle' }
                : { text: answer.reason ?? 'That username is taken', color: 'danger', icon: 'close-circle' };

  const suggestions = answer && !answer.available ? answer.suggestions : [];

  return (
    <View style={{ gap: 8 }}>
      <Field
        label="Username"
        value={value}
        onChangeText={text => onChange(cleanUsername(text))}
        placeholder="e.g. harsh_17"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        maxLength={USERNAME_MAX}
      />
      <View style={styles.status}>
        {waiting && value !== '' ? (
          <ActivityIndicator size="small" color={c.textMuted} />
        ) : (
          status.icon && <Ionicons name={status.icon} size={15} color={c[status.color]} />
        )}
        <T v="caption" color={status.color} style={{ flex: 1 }}>
          {status.text}
        </T>
      </View>
      {suggestions.length > 0 && (
        <View style={{ gap: 6 }}>
          <T v="caption" color="textMuted">
            Free right now:
          </T>
          <View style={styles.chips}>
            {suggestions.map(name => (
              <Pressable
                key={name}
                accessibilityRole="button"
                accessibilityLabel={`Use ${name}`}
                onPress={() => {
                  tap();
                  onChange(name);
                  // Already known to be free, so there is no need to wait for the pause.
                  setAsked(name);
                }}
                style={({ pressed }) => [styles.chip, { backgroundColor: c.brandSoft }, pressed && { opacity: 0.7 }]}
              >
                <T v="label" color="brand">
                  {name}
                </T>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
