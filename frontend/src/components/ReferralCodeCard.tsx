import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ReferralPreview, ReferralSource } from '@/api/dietitianTypes';
import { useDietitianMe, useReferralLookup } from '@/hooks/dietitian';
import { useTheme } from '@/theme';
import { Button } from './Button';
import { ReferralConsentSheet } from './ReferralConsent';
import { T } from './T';
import { Card, Field, InlineError, Row } from './ui';

/**
 * Where a client enters their dietitian's code. Checking the code shows who it belongs to and
 * what they would see; connecting is a separate tap (ReferralConsent).
 *
 * For someone who already has a dietitian it folds down to one row that opens it, since
 * another code is the rarer case then. `onDismiss` adds a way to put the card away.
 */
export function ReferralCodeCard({
  source,
  title = 'Have a code from your dietitian?',
  hint = 'Enter it to connect with them. You will see who it is before anything is shared.',
  onDismiss,
  onLinked,
}: {
  source: ReferralSource;
  title?: string;
  hint?: string;
  onDismiss?: () => void;
  onLinked?: () => void;
}) {
  const { c } = useTheme();
  const me = useDietitianMe();
  const hasDietitian = (me.data?.dietitians.length ?? 0) > 0;
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<ReferralPreview | null>(null);
  const lookup = useReferralLookup();

  // Not drawn until it is known whether they have a dietitian, so the card does not change shape on arrival.
  if (me.isPending) return null;

  if (hasDietitian && !open) {
    return (
      <Card style={styles.row}>
        <Row icon="key-outline" title="Have another dietitian's code?" onPress={() => setOpen(true)} last />
      </Card>
    );
  }

  function check() {
    if (!code.trim()) return;
    lookup.mutate(code, { onSuccess: setPreview });
  }

  function linked() {
    setPreview(null);
    setCode('');
    setOpen(false);
    lookup.reset();
    onLinked?.();
  }

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: c.brandSoft }]}>
          <Ionicons name="people-outline" size={20} color={c.brand} />
        </View>
        <View style={styles.words}>
          <T v="strong">{title}</T>
          <T v="small" color="textMuted">
            {hint}
          </T>
        </View>
        {(onDismiss || (hasDietitian && open)) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={10}
            onPress={() => (onDismiss ? onDismiss() : setOpen(false))}
          >
            <Ionicons name="close" size={20} color={c.textFaint} />
          </Pressable>
        )}
      </View>

      <Field
        value={code}
        onChangeText={text => {
          setCode(text);
          if (lookup.error) lookup.reset();
        }}
        placeholder="e.g. PRIYA-7K3Q"
        accessibilityLabel="Dietitian's code"
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={20}
        returnKeyType="go"
        onSubmitEditing={check}
      />
      <InlineError error={lookup.error} />
      <Button title="Connect" onPress={check} loading={lookup.isPending} disabled={!code.trim()} />

      <ReferralConsentSheet preview={preview} source={source} onClose={() => setPreview(null)} onDone={linked} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  row: { paddingVertical: 4 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2 },
});
