import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import type { OtpTarget } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { CODE_LENGTH, CodeEntry } from '@/components/CodeEntry';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';

export default function Verify() {
  const { verifyOtp, sendOtp } = useAuth();
  // `code` is there when the screen was opened from the button in the sign-in email.
  const { channel, to, wait, code } = useLocalSearchParams<{ channel: 'email' | 'phone'; to: string; wait?: string; code?: string }>();
  // Reached without the address the code went to (an old screen come back to after being
  // signed out, or a link cut short): there is no code to enter here, so it is sign-in.
  if (!to?.trim() || (channel !== 'email' && channel !== 'phone')) return <Redirect href="/sign-in" />;
  const target: OtpTarget = channel === 'phone' ? { channel: 'phone', phone: to } : { channel: 'email', email: to };

  return (
    <Screen nav="back" title="">
      <View style={{ gap: 8, marginTop: 8 }}>
        <T v="title">Enter your code</T>
        <T color="textMuted">
          We sent a {CODE_LENGTH}-digit code to {to}. It is valid for 10 minutes.
        </T>
      </View>

      {/* On the right code the auth gate in the root layout takes it from here. */}
      <CodeEntry
        to={to}
        sms={channel === 'phone'}
        resendAfterSec={wait ? Number(wait) : undefined}
        initialCode={code}
        onVerify={code => verifyOtp(target, code)}
        onResend={() => sendOtp(target)}
      />
    </Screen>
  );
}
