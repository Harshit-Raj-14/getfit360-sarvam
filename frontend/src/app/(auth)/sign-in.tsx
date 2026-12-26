import { Ionicons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { GoogleButton } from '@/components/GoogleButton';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Field, InlineError } from '@/components/ui';
import { LiveDemo } from '@/components/LiveDemo';
import { appleSignInSupported, getAppleSignIn } from '@/lib/apple';
import { isMocked } from '@/lib/config';
import { getGoogleIdToken } from '@/lib/google';
import { type Channel, DEFAULT_DIAL_CODE, looksLikeEmail, parseIdentifier } from '@/lib/identifier';
import { radius, space, useTheme } from '@/theme';

type Method = 'google' | 'apple' | 'email' | 'phone';

/**
 * The ways in the server is set up with, shown until it has said which are on, so the screen
 * is ready the moment it opens rather than after a request (a slow one when the server has
 * been asleep). Its answer replaces them; a way in it has switched off is refused by it anyway.
 */
const USUAL_METHODS: Method[] = ['google', 'apple', 'email'];

/**
 * Height of the animation box at the top, in points. Smaller lifts the sign-in box up the
 * screen; larger gives the animation more room. Remove the value (undefined) to let the box
 * take all the space left over. On short screens, or with the keyboard up, it shrinks anyway.
 */
const DEMO_HEIGHT: number | undefined = 380;

/**
 * Extra space between the animation and the sign-in box below it, in points (on top of the
 * usual gap). Larger moves the email box lower. On short screens the animation gives up
 * height to keep this space, so the sign-in box always stays on screen.
 */
const FORM_GAP = 25;

/** True while the on-screen keyboard is up. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}

/** Wording of the one sign-in box, for whichever code channels the server has switched on. */
function boxCopy(channels: readonly Channel[]) {
  const email = channels.includes('email');
  const phone = channels.includes('phone');
  if (email && phone) return { label: 'Email or phone number', placeholder: 'you@example.com or 98765 43210' };
  if (phone) return { label: 'Phone number', placeholder: '98765 43210' };
  return { label: 'Email address', placeholder: 'you@example.com' };
}

export default function SignIn() {
  const { c, isDark } = useTheme();
  const { sendOtp, signInWithGoogle, signInWithApple } = useAuth();

  // The server decides which ways in are switched on, so they can change without an app update.
  const methods = useQuery({
    queryKey: ['auth', 'methods'],
    queryFn: () => api.get<{ methods: Method[] }>('/auth/methods', { auth: false }),
    // Changes only with the server's own setup.
    staleTime: 60 * 60_000,
    placeholderData: { methods: USUAL_METHODS },
  });
  // Not reached: the usual ways in stay, and the server says so if one is off when it is tried.
  const enabled = methods.data?.methods ?? USUAL_METHODS;
  const channels = (['email', 'phone'] as const).filter(m => enabled.includes(m));
  const copy = boxCopy(channels);
  // Apple's sign-in exists on iPhones only, so the button is never shown anywhere else.
  const showApple = appleSignInSupported && enabled.includes('apple');

  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState<'otp' | 'google' | 'apple' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const typing = useKeyboardOpen();

  const target = parseIdentifier(identifier, channels);
  const typingPhone = channels.includes('phone') && identifier.trim() !== '' && !looksLikeEmail(identifier);

  // New and returning users take the same step: a code proves the email or number is theirs,
  // and the account is created on first use.
  async function submitOtp() {
    if (!target || busy !== null) return;
    setBusy('otp');
    setError(null);
    try {
      const sent = await sendOtp(target);
      router.push({
        pathname: '/verify',
        params: {
          channel: target.channel,
          to: target.channel === 'email' ? target.email : target.phone,
          ...(sent?.resendAfterSec ? { wait: String(sent.resendAfterSec) } : {}),
        },
      });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  // Google has already verified the email, so there is no code: the auth gate in the root
  // layout sends a new account to onboarding and a returning one home.
  async function submitGoogle() {
    setBusy('google');
    setError(null);
    try {
      // The demo backend accepts any token, so it skips Google's account picker.
      const idToken = isMocked('auth') ? 'demo' : await getGoogleIdToken();
      if (idToken) await signInWithGoogle(idToken);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  // Like Google: Apple has verified the person, so there is no code.
  async function submitApple() {
    if (busy !== null) return;
    setBusy('apple');
    setError(null);
    try {
      const apple = await getAppleSignIn();
      if (apple) await signInWithApple(apple.identityToken, apple.nonce, apple.fullName);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen scroll={false}>
      <View style={styles.fill}>
      {/* The app at work, on a loop. It stays while typing and takes whatever room the keyboard leaves. */}
      <LiveDemo stageHeight={DEMO_HEIGHT} />

      {/* Everything to tap sits at the bottom, within reach of a thumb. */}
      <View style={[styles.actions, { marginTop: FORM_GAP }]}>
          <>
            {channels.length > 0 && (
              // The main way in, set on its own tint so the eye lands on it after the film above.
              <View style={[styles.panel, { backgroundColor: c.brandSoft }]}>
                <View style={styles.panelHead}>
                  <Ionicons name="lock-closed" size={13} color={c.brand} />
                  <T v="label" color="brand" numberOfLines={1} style={{ flex: 1 }}>
                    {"No password needed. We'll send you a code."}
                  </T>
                </View>
                <Field
                  value={identifier}
                  onChangeText={text => {
                    setIdentifier(text);
                    setError(null);
                  }}
                  placeholder={copy.label}
                  accessibilityLabel={copy.label}
                  keyboardType={channels.includes('email') ? 'email-address' : 'phone-pad'}
                  autoCapitalize="none"
                  autoComplete={channels.length > 1 ? 'username' : channels[0] === 'email' ? 'email' : 'tel'}
                  autoCorrect={false}
                  returnKeyType="go"
                  onSubmitEditing={submitOtp}
                />
                {typingPhone && (
                  <T v="caption" color="textFaint">
                    {target?.channel === 'phone'
                      ? `We will text a code to ${target.phone}.`
                      : `Numbers without a country code are taken as ${DEFAULT_DIAL_CODE}.`}
                  </T>
                )}
                <Button title="Continue" onPress={submitOtp} loading={busy === 'otp'} disabled={!target || busy !== null} />
              </View>
            )}

            <InlineError error={error} />

            {/* While typing, the other ways in step aside so the pictures above keep their room. */}
            {!typing && (
              <>
            {channels.length > 0 && (enabled.includes('google') || showApple) && (
              <View style={styles.divider}>
                <View style={[styles.line, { backgroundColor: c.border }]} />
                <T v="caption" color="textFaint">
                  or
                </T>
                <View style={[styles.line, { backgroundColor: c.border }]} />
              </View>
            )}

            {showApple && (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={
                  isDark
                    ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                    : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                }
                cornerRadius={27}
                style={[styles.apple, busy !== null && { opacity: 0.5 }]}
                onPress={submitApple}
              />
            )}

            {enabled.includes('google') && (
              <GoogleButton onPress={submitGoogle} loading={busy === 'google'} disabled={busy !== null} />
            )}

            {/* With the code box shown, its panel already says this; the line is only needed without it. */}
            {(isMocked('auth') || channels.length === 0) && (
              <T v="caption" color="textFaint" center>
                {isMocked('auth')
                  ? `Demo mode: ${isMocked('ai') ? 'nothing leaves this device' : 'what you log stays on this device; only what the AI reads is sent'}${channels.length ? ', and the code is 1234' : ''}.`
                  : 'No password needed. New here? Signing in creates your account.'}
              </T>
            )}
              </>
            )}
          </>
      </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: space.lg },
  actions: { gap: 12 },
  panel: { gap: 10, padding: 12, borderRadius: radius.lg },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  apple: { height: 54, width: '100%' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flex: 1, height: StyleSheet.hairlineWidth },
});
