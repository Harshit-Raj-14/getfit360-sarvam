import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import type { OtpSent, OtpTarget } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { CODE_LENGTH, CodeEntry } from '@/components/CodeEntry';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Field, InlineError } from '@/components/ui';
import { DEFAULT_DIAL_CODE, parseIdentifier } from '@/lib/identifier';
import { goBack } from '@/lib/nav';
import { toast } from '@/lib/toast';

/**
 * Adds (or changes) the email address or phone number on the signed-in account. The new one
 * is proved with a code first, the same way as at sign-in.
 */
export default function Contact() {
  const { user, sendContactOtp, verifyContactOtp } = useAuth();
  const { channel } = useLocalSearchParams<{ channel: 'email' | 'phone' }>();
  const isEmail = channel !== 'phone';
  const current = isEmail ? user?.email : user?.phone;
  const noun = isEmail ? 'email address' : 'phone number';

  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState<{ target: OtpTarget; timing: OtpSent } | null>(null);

  const target = parseIdentifier(value, [isEmail ? 'email' : 'phone']);
  const to = sent ? (sent.target.channel === 'email' ? sent.target.email : sent.target.phone) : '';

  async function send() {
    if (!target || busy) return;
    setBusy(true);
    setError(null);
    try {
      setSent({ target, timing: await sendContactOtp(target) });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Screen nav="back" title="" onNav={() => setSent(null)}>
        <View style={{ gap: 8, marginTop: 8 }}>
          <T v="title">Enter your code</T>
          <T color="textMuted">
            We sent a {CODE_LENGTH}-digit code to {to}. It is valid for 10 minutes.
          </T>
        </View>
        <CodeEntry
          to={to}
          sms={sent.target.channel === 'phone'}
          resendAfterSec={sent.timing.resendAfterSec}
          onVerify={async code => {
            await verifyContactOtp(sent.target, code);
            toast(isEmail ? 'Email address added' : 'Phone number added');
            goBack();
          }}
          onResend={() => sendContactOtp(sent.target)}
        />
      </Screen>
    );
  }

  return (
    <Screen
      nav="back"
      title={`${current ? 'Change' : 'Add'} ${noun}`}
      footer={<Button title="Send me a code" onPress={send} loading={busy} disabled={!target} />}
    >
      <T color="textMuted">
        {current
          ? `Your ${noun} is ${current}. Enter the new one and we will send it a code to confirm it is yours.`
          : `Add ${isEmail ? 'an' : 'a'} ${noun} so you can also sign in with it. We will send it a code to confirm it is yours.`}
      </T>

      <Field
        label={isEmail ? 'Email address' : 'Phone number'}
        value={value}
        onChangeText={text => {
          setValue(text);
          setError(null);
        }}
        placeholder={isEmail ? 'you@example.com' : '98765 43210'}
        keyboardType={isEmail ? 'email-address' : 'phone-pad'}
        autoCapitalize="none"
        autoComplete={isEmail ? 'email' : 'tel'}
        autoCorrect={false}
        autoFocus
        returnKeyType="go"
        onSubmitEditing={send}
      />
      {!isEmail && (
        <T v="caption" color="textFaint">
          {target?.channel === 'phone'
            ? `We will text a code to ${target.phone}.`
            : `Numbers without a country code are taken as ${DEFAULT_DIAL_CODE}.`}
        </T>
      )}

      <InlineError error={error} />
    </Screen>
  );
}
