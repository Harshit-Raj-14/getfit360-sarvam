import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ReferralCodePanel } from '@/components/dietitian/ReferralCodePanel';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card } from '@/components/ui';
import { useTheme } from '@/theme';

const STEPS: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: 'share-outline', text: 'Send them your code or link, or read it out.' },
  { icon: 'key-outline', text: 'They enter it in the app, under Profile. A link fills it in for them.' },
  { icon: 'checkmark-circle-outline', text: 'They see your name and what you will see, and agree. They then appear in your Clients.' },
];

/** The dietitian's referral code: what clients enter to connect with her themselves. */
export default function MyReferralCode() {
  const { c } = useTheme();
  return (
    <Screen nav="back" title="My referral code" onNav={() => (router.canGoBack() ? router.back() : router.replace('/(dietitian)/me'))}>
      <Card style={{ gap: 14 }}>
        <View style={{ gap: 4 }}>
          <T v="strong">Your code</T>
          <T v="small" color="textMuted">
            Anyone with this code can connect with you as your client, once they agree to share their diary with you.
          </T>
        </View>
        <ReferralCodePanel full />
      </Card>

      <Card style={{ gap: 12 }}>
        <T v="strong">How clients use it</T>
        {STEPS.map(step => (
          <View key={step.icon} style={styles.step}>
            <Ionicons name={step.icon} size={18} color={c.brand} />
            <T v="small" style={{ flex: 1 }}>
              {step.text}
            </T>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
});
