import * as Clipboard from 'expo-clipboard';
import React from 'react';
import { Linking, Share, StyleSheet, View } from 'react-native';
import type { ReferralCode } from '@/api/dietitianTypes';
import { useAuth } from '@/auth/AuthContext';
import { useMyReferralCode, useRotateReferralCode } from '@/hooks/dietitian';
import { confirm } from '@/lib/confirm';
import { toast } from '@/lib/toast';
import { radius, useTheme } from '@/theme';
import { Button } from '../Button';
import { T } from '../T';
import { ErrorState, InlineError, Loading } from '../ui';

// The words the client follows, kept the same as on their screen: the round profile button at
// the top of every tab, then the "Have a code from your dietitian?" card (ReferralCodeCard).
const CARD_TITLE = 'Have a code from your dietitian?';
const WHAT_I_SEE = 'Once we are connected, I can see your food diary and progress, and send you meal plans. You can disconnect any time from your profile.';

/**
 * For WhatsApp, which turns *words* bold: the code stands alone in bold, then numbered steps.
 * With a link, tapping it is the quick way; the steps are the way by hand.
 */
export function whatsappMessage({ code, url }: ReferralCode, from: string | null): string {
  return [
    `Hi! 👋 I'd like to be your dietitian on *GetFit 360*.`,
    '',
    `🔑 Your code: *${code}*`,
    '',
    ...(url ? [`⚡ *Quickest:* tap this link, then tap *Connect*`, url, '', `*Or connect by hand:*`] : [`*How to connect (1 minute):*`]),
    `1️⃣ Install *GetFit 360* and sign in`,
    `2️⃣ Tap the round profile button at the top of the screen`,
    `3️⃣ Under _${CARD_TITLE}_ type *${code}*`,
    `4️⃣ Tap *Connect*, check it's me, and agree`,
    '',
    WHAT_I_SEE,
    ...(from ? ['', `– ${from}`] : []),
  ].join('\n');
}

/** For email, which shows text as it is: the code set apart between rules, then numbered steps. */
export function emailMessage({ code, url }: ReferralCode, from: string | null): { subject: string; body: string } {
  const rule = '------------------------------';
  const body = [
    'Hi,',
    '',
    "I'd like to be your dietitian on GetFit 360. To connect with me, use my code:",
    '',
    rule,
    `   YOUR CODE:  ${code}`,
    rule,
    '',
    'How to connect (it takes a minute):',
    '',
    '1. Install the GetFit 360 app and sign in.',
    '2. Tap the round profile button at the top of the screen.',
    `3. Under "${CARD_TITLE}", enter ${code}`,
    '4. Tap Connect, check that it is me, and agree.',
    ...(url ? ['', 'Quicker: open this link on your phone and tap Connect. The code is filled in for you.', url] : []),
    '',
    WHAT_I_SEE,
    '',
    from ? `Thanks,\n${from}` : 'Thanks',
  ].join('\n');
  return { subject: `Connect with me on GetFit 360 (your code: ${code})`, body };
}

/**
 * The dietitian's referral code, big enough to read out, sent by WhatsApp or email in words made
 * for each, copied, or shared to any other app. `full` adds the way to replace the code (the old
 * one stops working), which belongs on its own screen.
 */
export function ReferralCodePanel({ full }: { full?: boolean }) {
  const { c } = useTheme();
  const { profile } = useAuth();
  const mine = useMyReferralCode();
  const rotate = useRotateReferralCode();

  if (mine.isPending) return <Loading shape="rows" />;
  if (mine.isError) return <ErrorState error={mine.error} onRetry={() => mine.refetch()} placed />;
  const referral = mine.data;
  const from = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || null;
  const email = emailMessage(referral, from);

  function copy() {
    Clipboard.setStringAsync(referral.code).then(
      () => toast('Code copied'),
      () => {},
    );
  }

  /** Any other app: the email words, as they read well without WhatsApp's bold. */
  function shareElsewhere() {
    Share.share({ message: email.body, title: email.subject }, { subject: email.subject }).catch(() => {});
  }

  function sendWhatsapp() {
    // wa.me opens WhatsApp where it is installed, and WhatsApp Web where it is not.
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(whatsappMessage(referral, from))}`).catch(shareElsewhere);
  }

  function sendEmail() {
    Linking.openURL(`mailto:?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`).catch(() => {
      toast('No email app found');
      shareElsewhere();
    });
  }

  async function replace() {
    const sure = await confirm(
      'Make a new code?',
      `${referral.code} will stop working straight away, including any links you have already sent. Your clients stay connected.`,
      'Make a new code',
    );
    if (sure) rotate.mutate(undefined, { onSuccess: next => toast(`Your new code is ${next.code}`) });
  }

  return (
    <View style={styles.wrap}>
      <View style={[styles.code, { backgroundColor: c.brandSoft }]}>
        <T v="title" color="brand" selectable accessibilityLabel={`Your code: ${referral.code.split('').join(' ')}`} style={styles.codeText}>
          {referral.code}
        </T>
      </View>
      <View style={styles.buttons}>
        <Button title="WhatsApp" icon="logo-whatsapp" onPress={sendWhatsapp} style={{ flex: 1 }} />
        <Button title="Email" icon="mail-outline" onPress={sendEmail} style={{ flex: 1 }} />
      </View>
      <View style={styles.buttons}>
        <Button title="Copy code" icon="copy-outline" variant="secondary" small onPress={copy} style={{ flex: 1 }} />
        <Button title="Other apps" icon="share-outline" variant="secondary" small onPress={shareElsewhere} style={{ flex: 1 }} />
      </View>
      {full && (
        <>
          <InlineError error={rotate.error} />
          <Button title="Make a new code" variant="ghost" small onPress={replace} loading={rotate.isPending} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  code: { borderRadius: radius.md, paddingVertical: 18, alignItems: 'center' },
  codeText: { letterSpacing: 2 },
  buttons: { flexDirection: 'row', gap: 10 },
});
