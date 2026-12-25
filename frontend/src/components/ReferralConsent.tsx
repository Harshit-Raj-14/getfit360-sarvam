import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { ReferralPreview, ReferralSource } from '@/api/dietitianTypes';
import { useRedeemReferral } from '@/hooks/dietitian';
import { toast } from '@/lib/toast';
import { useTheme } from '@/theme';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { T } from './T';
import { InlineError } from './ui';

const SHARED: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: 'restaurant-outline', text: 'Your food diary, water and activity' },
  { icon: 'stats-chart-outline', text: 'Your reports, progress and weight' },
  { icon: 'calendar-outline', text: 'They can set your goal and send you meal plans' },
  { icon: 'chatbubble-ellipses-outline', text: 'You can message each other' },
];

/**
 * Who a referral code belongs to and what connecting means, with the button that agrees.
 * Agreeing is what links the two: the dietitian does not have to accept.
 */
export function ReferralConsent({
  preview,
  source,
  onDone,
  onCancel,
}: {
  preview: ReferralPreview;
  source: ReferralSource;
  /** Connected (or already were). */
  onDone: () => void;
  onCancel: () => void;
}) {
  const { c } = useTheme();
  const redeem = useRedeemReferral();
  const name = preview.dietitian.name;

  if (preview.alreadyLinked) {
    return (
      <View style={styles.wrap}>
        <T>You are already connected with {name}. You can find them on your Today page.</T>
        <Button title="OK" onPress={onDone} />
      </View>
    );
  }

  function connect() {
    redeem.mutate(
      { code: preview.code, source },
      {
        onSuccess: () => {
          toast(`You are now connected with ${name}`);
          onDone();
        },
      },
    );
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: c.brandSoft }]}>
          <Ionicons name="medkit-outline" size={22} color={c.brand} />
        </View>
        <View style={{ flex: 1 }}>
          <T v="strong">{name}</T>
          <T v="small" color="textMuted">
            Dietitian on GetFit 360
          </T>
        </View>
      </View>

      <T v="small" color="textMuted">
        If you connect, {name} will be able to:
      </T>
      <View style={{ gap: 10 }}>
        {SHARED.map(item => (
          <View key={item.icon} style={styles.point}>
            <Ionicons name={item.icon} size={18} color={c.brand} />
            <T v="small" style={{ flex: 1 }}>
              {item.text}
            </T>
          </View>
        ))}
      </View>
      <T v="caption" color="textMuted">
        You can stop sharing with them at any time from your Today page.
      </T>

      <InlineError error={redeem.error} />

      <View style={{ gap: 8 }}>
        <Button title={`Connect with ${name}`} onPress={connect} loading={redeem.isPending} />
        <Button title="Not now" variant="ghost" onPress={onCancel} disabled={redeem.isPending} />
      </View>
    </View>
  );
}

/** The same, in a panel over the current screen. */
export function ReferralConsentSheet({
  preview,
  source,
  onClose,
  onDone,
}: {
  preview: ReferralPreview | null;
  source: ReferralSource;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Sheet visible={!!preview} onClose={onClose} title="Connect with your dietitian">
      {preview && <ReferralConsent preview={preview} source={source} onDone={onDone} onCancel={onClose} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  point: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
