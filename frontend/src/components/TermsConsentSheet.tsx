import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { PrivacyPolicy } from '@/api/types';
import { usePrivacyPolicy, useTerms } from '@/hooks/queries';
import { radius, useTheme } from '@/theme';
import { Button, tap } from './Button';
import { Sheet } from './Sheet';
import { T } from './T';
import { InlineError, Loading, Segmented } from './ui';

type Doc = 'terms' | 'privacy';

// Shown when the full texts cannot be fetched: the points that matter most, kept in the app.
// The same as the server's `inShort` in lib/terms.ts.
const IN_SHORT = [
  'You must be 18 or older to use GetFit 360.',
  'GetFit 360 is not medical advice. Its calories, nutrients and targets are estimates. Check with a doctor before a big change to your diet.',
  'Food read from a photo, your voice or a barcode can be wrong. Check what is logged.',
  'Be kind in the community, and post only what you have the right to share.',
  'Your information is used only to run the app. It is never sold or used for advertising.',
];

/**
 * The last thing before an account is made: the terms and the privacy policy to read (reading
 * them is not forced), a big tick to agree, and the button that creates the account. The button
 * works only once the tick is on. `error` is what the server said, shown above the button.
 */
export function TermsConsentSheet({
  visible,
  onClose,
  onAgree,
  saving,
  error,
}: {
  visible: boolean;
  onClose: () => void;
  onAgree: () => void;
  saving: boolean;
  error: unknown;
}) {
  const { c } = useTheme();
  const [agreed, setAgreed] = useState(false);
  const [doc, setDoc] = useState<Doc>('terms');
  const terms = useTerms();
  const privacy = usePrivacyPolicy();

  // Closed without agreeing, it asks afresh the next time.
  function close() {
    setAgreed(false);
    setDoc('terms');
    onClose();
  }

  const shown = doc === 'terms' ? terms : privacy;

  return (
    <Sheet
      visible={visible}
      onClose={saving ? () => {} : close}
      title="Before you start"
      tall
      footer={
        <>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            accessibilityLabel="I am 18 or older and I agree to the Terms and Conditions and the Privacy Policy"
            onPress={() => {
              tap();
              setAgreed(!agreed);
            }}
            disabled={saving}
            style={({ pressed }) => [
              styles.agree,
              { borderColor: agreed ? c.brand : c.border, backgroundColor: agreed ? c.brandSoft : c.surface },
              pressed && { opacity: 0.85 },
            ]}
          >
            <View style={[styles.box, { borderColor: agreed ? c.brand : c.textFaint, backgroundColor: agreed ? c.brand : 'transparent' }]}>
              {agreed && <Ionicons name="checkmark" size={26} color={c.onBrand} />}
            </View>
            <T v="strong" style={{ flex: 1 }}>
              I am 18 or older and I agree to the Terms and Conditions and the Privacy Policy
            </T>
          </Pressable>
          <InlineError error={error} />
          <Button title="Agree and create my account" icon="checkmark-circle" onPress={onAgree} disabled={!agreed} loading={saving} />
        </>
      }
    >
      <T color="textMuted">Please read our Terms and Conditions and Privacy Policy. The main points:</T>
      <View style={[styles.points, { backgroundColor: c.surfaceAlt }]}>
        {(terms.data?.inShort ?? IN_SHORT).map(text => (
          <Point key={text} text={text} />
        ))}
      </View>

      <Segmented
        options={[
          { value: 'terms', label: 'Terms and Conditions' },
          { value: 'privacy', label: 'Privacy Policy' },
        ]}
        value={doc}
        onChange={setDoc}
      />
      {shown.isPending ? (
        <Loading shape="text" />
      ) : shown.data ? (
        <FullText doc={shown.data} />
      ) : (
        <View style={{ gap: 8 }}>
          <T v="small" color="textMuted">
            The full text could not be loaded just now. You can read it later under Profile.
          </T>
          <Button title="Try again" variant="secondary" small onPress={() => shown.refetch()} loading={shown.isRefetching} />
        </View>
      )}
    </Sheet>
  );
}

function FullText({ doc }: { doc: PrivacyPolicy }) {
  return (
    <View style={{ gap: 14 }}>
      <T v="small" color="textMuted">
        {doc.operator} · Last updated {doc.updated}
      </T>
      {doc.sections.map(section => (
        <View key={section.title} style={{ gap: 6 }}>
          <T v="strong">{section.title}</T>
          {section.paragraphs.map(text => (
            <T key={text} v="small">
              {text}
            </T>
          ))}
          {section.points?.map(text => <Point key={text} text={text} small />)}
        </View>
      ))}
    </View>
  );
}

function Point({ text, small }: { text: string; small?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <T v={small ? 'small' : undefined} color="textMuted">
        •
      </T>
      <T v={small ? 'small' : undefined} style={{ flex: 1 }}>
        {text}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  points: { borderRadius: radius.md, padding: 14, gap: 8 },
  agree: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 2, borderRadius: radius.md, padding: 16 },
  box: { width: 36, height: 36, borderRadius: 8, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
});
