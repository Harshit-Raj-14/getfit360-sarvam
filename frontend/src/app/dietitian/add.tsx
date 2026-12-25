import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientInvite, ClientSummary } from '@/api/dietitianTypes';
import { Button, tap } from '@/components/Button';
import { CODE_LENGTH, CodeEntry } from '@/components/CodeEntry';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { ReferralCodePanel } from '@/components/dietitian/ReferralCodePanel';
import { Card, Field, InlineError } from '@/components/ui';
import { useClientActions } from '@/hooks/dietitian';
import { radius, useTheme } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;
type Stage = 'details' | 'code' | 'done';

const STAGES: { value: Stage; label: string }[] = [
  { value: 'details', label: 'Their details' },
  { value: 'code', label: 'Their code' },
  { value: 'done', label: 'Done' },
];

const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

function close() {
  if (router.canGoBack()) router.back();
  else router.replace('/(dietitian)');
}

/**
 * Adding a client, in three steps on one page: their email, the code that was emailed to them, and then what to do about their profile.
 * The client reading the code out is their agreement; nothing is made before it checks out.
 */
export default function AddClient() {
  const { c } = useTheme();
  const { invite, verify } = useClientActions();
  const [stage, setStage] = useState<Stage>('details');
  const [email, setEmail] = useState('');
  /** What the server said when the code was sent. */
  const [sent, setSent] = useState<ClientInvite | null>(null);
  const [added, setAdded] = useState<{ client: ClientSummary; created: boolean } | null>(null);

  const mail = email.trim().toLowerCase();
  // The client always picks their own username, the first time they sign in.
  const canSend = looksLikeEmail(mail);
  const request = { email: mail };
  const at = STAGES.findIndex(s => s.value === stage);

  async function send() {
    if (!canSend || invite.isPending) return;
    try {
      setSent(await invite.mutateAsync(request));
      setStage('code');
    } catch {
      // Shown under the boxes from the mutation.
    }
  }

  function startOver() {
    invite.reset();
    verify.reset();
    setEmail('');
    setSent(null);
    setAdded(null);
    setStage('details');
  }

  const client = added?.client;
  const clientName = client ? [client.user.firstName, client.user.lastName].filter(Boolean).join(' ') || client.user.name : '';

  return (
    <Screen nav="close" title="Add a client" onNav={close} scrollResetKey={stage}>
      <View style={styles.steps} accessibilityLabel={`Step ${at + 1} of ${STAGES.length}: ${STAGES[at].label}`}>
        {STAGES.map((s, i) => (
          <View key={s.value} style={{ flex: 1, gap: 6 }}>
            <View style={[styles.stepBar, { backgroundColor: i <= at ? c.brand : c.track }]} />
            <T v="caption" color={i === at ? 'brand' : 'textFaint'} numberOfLines={1}>
              {i + 1}. {s.label}
            </T>
          </View>
        ))}
      </View>

      {stage === 'details' && (
        <>
          <View style={styles.head}>
            <T v="title">Who are you adding?</T>
            <T color="textMuted">
              We email them a code. They tell you the code, and that is how they agree to be your client. Nothing is created before that.
            </T>
          </View>
          <Field
            label="Their email"
            value={email}
            onChangeText={text => {
              setEmail(text);
              if (invite.isError) invite.reset();
            }}
            placeholder="client@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            autoFocus
            error={mail !== '' && mail.includes('@') && mail.includes('.') && !looksLikeEmail(mail) ? 'Check the email address.' : null}
          />
          <InlineError error={invite.error} />
          <Button title="Send the code" icon="mail-outline" onPress={send} loading={invite.isPending} disabled={!canSend} />

          <View style={styles.or}>
            <View style={[styles.orLine, { backgroundColor: c.border }]} />
            <T v="caption" color="textFaint">
              OR
            </T>
            <View style={[styles.orLine, { backgroundColor: c.border }]} />
          </View>
          <Card style={{ gap: 12 }}>
            <View style={{ gap: 2 }}>
              <T v="strong">Share your code</T>
              <T v="small" color="textMuted">
                They enter it in the app themselves and agree there. No email needed.
              </T>
            </View>
            <ReferralCodePanel />
          </Card>
        </>
      )}

      {stage === 'code' && sent && (
        <>
          <View style={styles.head}>
            <T v="title">Ask them for the code</T>
            <T color="textMuted">
              We sent a {CODE_LENGTH}-digit code to {sent.email}. Ask them for it and type it in here.
            </T>
          </View>
          {sent.existingAccount && (
            <View style={[styles.note, { backgroundColor: c.brandSoft }]}>
              <Ionicons name="information-circle" size={20} color={c.brand} />
              <T v="small" style={{ flex: 1 }}>
                They already use GetFit 360. The code links their account to you; nothing they have logged is changed.
              </T>
            </View>
          )}
          <CodeEntry
            to={sent.email}
            resendAfterSec={sent.resendAfterSec}
            checkingText="Got the code. Adding them as your client…"
            onVerify={async code => {
              setAdded(await verify.mutateAsync({ ...request, email: sent.email, code }));
              setStage('done');
            }}
            onResend={async () => {
              const again = await invite.mutateAsync({ ...request, email: sent.email });
              setSent(again);
              return again;
            }}
          />
          <Button
            title="Use a different email"
            variant="ghost"
            small
            onPress={() => {
              invite.reset();
              setStage('details');
            }}
          />
        </>
      )}

      {stage === 'done' && client && (
        <>
          <View style={styles.done}>
            <View style={[styles.tick, { backgroundColor: c.brandSoft }]}>
              <Ionicons name="checkmark" size={40} color={c.brand} />
            </View>
            <T v="title" center>
              {clientName} is now your client
            </T>
            <T color="textMuted" center>
              {added?.created
                ? `Their account is ready. They sign in with ${client.user.email ?? 'their email'}: no password, only a code.`
                : 'Their account is linked to you. You can see their diary and write to them from now on.'}
            </T>
          </View>

          {client.onboarded ? (
            <>
              <BigChoice
                icon="person-circle-outline"
                title={`Open ${clientName}`}
                hint="Their profile is already set up, so their days and goals are ready to look at."
                primary
                onPress={() => router.replace({ pathname: '/dietitian/client/[id]', params: { id: client.user.id } })}
              />
              <BigChoice icon="people-outline" title="Back to my clients" hint="They are in your list now." onPress={close} />
            </>
          ) : (
            <>
              <T v="label" color="textMuted" style={{ marginTop: 4 }}>
                Their profile still needs setting up. Who does it?
              </T>
              <BigChoice
                icon="create-outline"
                title="Set up their profile now"
                hint="You answer for them: weight, height, activity, goal and diet. They land straight on their home page when they sign in."
                primary
                onPress={() => router.replace({ pathname: '/dietitian/onboard', params: { clientId: client.user.id, name: clientName } })}
              />
              <BigChoice
                icon="time-outline"
                title="Skip, they will do it"
                hint="They answer the questions themselves the first time they sign in. You can still do it for them later from your list."
                onPress={close}
              />
            </>
          )}
          <Button title="Add another client" variant="ghost" small icon="person-add-outline" onPress={startOver} />
        </>
      )}
    </Screen>
  );
}

/** One of the two ways on from the last step: a whole card to tap, the suggested one in the brand colour. */
function BigChoice({ icon, title, hint, primary, onPress }: { icon: Icon; title: string; hint: string; primary?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const fg = primary ? c.onBrand : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${hint}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.choice, { backgroundColor: primary ? c.brand : c.surface, borderColor: primary ? c.brand : c.border }, pressed && { opacity: 0.8 }]}
    >
      <Ionicons name={icon} size={28} color={primary ? c.onBrand : c.brand} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="strong" style={{ color: fg }}>
          {title}
        </T>
        <T v="small" style={{ color: fg, opacity: primary ? 0.9 : 0.7 }}>
          {hint}
        </T>
      </View>
      <Ionicons name="chevron-forward" size={18} color={fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  or: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  orLine: { flex: 1, height: StyleSheet.hairlineWidth },
  steps: { flexDirection: 'row', gap: 8 },
  stepBar: { height: 4, borderRadius: 2 },
  head: { gap: 6, marginTop: 8 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.sm },
  done: { alignItems: 'center', gap: 10, marginTop: 16, marginBottom: 8 },
  tick: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: radius.lg, borderWidth: 1.5 },
});
