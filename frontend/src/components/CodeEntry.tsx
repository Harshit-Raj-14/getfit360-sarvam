import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { ApiError } from '@/api/errors';
import type { OtpSent } from '@/api/types';
import { Button } from '@/components/Button';
import { T } from '@/components/T';
import { InlineError } from '@/components/ui';
import { canReadSmsCode, listenForSmsCode } from '@/lib/smsCode';
import { radius, useTheme } from '@/theme';

/** How many digits a code has. The server's OTP_LENGTH is the same. */
export const CODE_LENGTH = 4;
const LENGTH = CODE_LENGTH;
/** Used until the server says how long to wait. */
const DEFAULT_RESEND_SECONDS = 30;

interface Props {
  /** The email address or phone number the code went to. */
  to: string;
  /** Checks the code. Resolves when it was right; rejects with the server's error when not. */
  onVerify: (code: string) => Promise<void>;
  /** Asks for a fresh code. */
  onResend: () => Promise<OtpSent | void>;
  /** Seconds to wait before the first resend, from the send that led here. */
  resendAfterSec?: number;
  /** The code comes by text message: on Android it is read from the message and submitted. */
  sms?: boolean;
  /** A code that came with the link that opened this screen (the button in the email): it is tried at once. */
  initialCode?: string;
  /** Said while a code that filled itself in is being checked. Sign-in's wording unless given. */
  checkingText?: string;
}

/** A code on its own in copied text: "482913", or the subject line it came in. */
const codeIn = (text: string) => text.match(new RegExp(`(?<!\\d)\\d{${LENGTH}}(?!\\d)`))?.[0] ?? null;

type CodeErrorDetails = { attemptsLeft?: number; expired?: boolean; retryAfterSec?: number };
const detailsOf = (err: unknown) => (err instanceof ApiError ? (err.details as CodeErrorDetails | undefined) : undefined);

/**
 * Entering a one-time code: one box per digit, paste, autofill from the message, and asking for a
 * new code. Used at sign-in and when adding an email or phone number to an account.
 */
export function CodeEntry({ to, onVerify, onResend, resendAfterSec, sms, initialCode, checkingText }: Props) {
  const { c } = useTheme();
  const input = useRef<TextInput>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [wait, setWait] = useState(resendAfterSec ?? DEFAULT_RESEND_SECONDS);
  // The code on screen can no longer work (too many wrong tries, or it ran out): only a new one will.
  const [dead, setDead] = useState(false);
  // Goes up with every code asked for: each wait for a text message catches one message.
  const [round, setRound] = useState(0);
  const fill = useRef<(text: string) => void>(() => {});
  /** The code on screen was filled in by the app, not typed. */
  const [filled, setFilled] = useState(false);
  const readsSms = !!sms && canReadSmsCode();

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(w => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function submit(token: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await onVerify(token);
      // The caller moves on from here.
    } catch (err) {
      const details = detailsOf(err);
      if (details?.attemptsLeft === 0 || details?.expired) {
        setDead(true);
        setWait(0);
      }
      setError(err);
      setCode('');
      setFilled(false);
      setBusy(false);
      input.current?.focus();
    }
  }

  function onChange(text: string) {
    // Pasted from the keyboard, a whole message ("Your code is 4829") gives its code; typed,
    // the digits are taken as they come.
    const digits = (codeIn(text) ?? text.replace(/\D/g, '')).slice(0, LENGTH);
    setCode(digits);
    if (digits.length === LENGTH && !busy && !dead) submit(digits);
  }

  useEffect(() => {
    fill.current = onChange;
  });
  useEffect(() => {
    if (!sms) return;
    return listenForSmsCode(LENGTH, received => {
      setFilled(true);
      fill.current(received);
    });
  }, [sms, round]);

  // Opened from the button in the email: the code came along, so there is nothing to type.
  const tried = useRef<string | null>(null);
  useEffect(() => {
    const given = initialCode ? codeIn(initialCode) : null;
    if (!given || given === tried.current) return;
    tried.current = given;
    setFilled(true);
    fill.current(given);
  }, [initialCode]);

  async function paste() {
    setError(null);
    const copied = await Clipboard.getStringAsync().catch(() => '');
    const digits = codeIn(copied) ?? copied.replace(/\D/g, '');
    if (digits.length < LENGTH) {
      setNotice(`Copy the ${LENGTH}-digit code first, then tap Paste.`);
      return;
    }
    onChange(digits);
  }

  async function resend() {
    setResending(true);
    setError(null);
    setNotice(null);
    try {
      const sent = await onResend();
      setDead(false);
      setCode('');
      setRound(r => r + 1);
      setWait(sent?.resendAfterSec ?? DEFAULT_RESEND_SECONDS);
      setNotice(`A new code is on its way to ${to}. The earlier one no longer works.`);
      input.current?.focus();
    } catch (err) {
      // The server says how long is left when it is too soon.
      const retry = detailsOf(err)?.retryAfterSec;
      if (retry) setWait(retry);
      setError(err);
    } finally {
      setResending(false);
    }
  }

  const attemptsLeft = detailsOf(error)?.attemptsLeft;

  return (
    <>
      <Pressable onPress={() => input.current?.focus()} accessibilityLabel="Verification code">
        <View style={styles.boxes}>
          {Array.from({ length: LENGTH }, (_, i) => (
            <View
              key={i}
              style={[
                styles.box,
                { backgroundColor: c.surface, borderColor: error ? c.danger : i === code.length ? c.brand : c.border },
              ]}
            >
              <T v="title" num>
                {code[i] ?? ''}
              </T>
            </View>
          ))}
        </View>
        <TextInput
          ref={input}
          value={code}
          onChangeText={onChange}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
          // No maxLength: it would cut a pasted message down before the code in it is found.
          caretHidden
          style={styles.hidden}
        />
      </Pressable>

      {/* For a text message: what the app will do by itself. For an email there is nothing to
          explain, so the box only appears once a code has come in and is being checked. */}
      {!dead && !error && (sms || (busy && filled)) && (
        <View style={[styles.auto, { backgroundColor: c.brandSoft }]}>
          {busy && filled ? (
            <Ionicons name="checkmark-circle" size={18} color={c.brand} />
          ) : readsSms ? (
            <ActivityIndicator size="small" color={c.brand} />
          ) : (
            <Ionicons name="flash-outline" size={18} color={c.brand} />
          )}
          <T v="small" style={{ flex: 1 }}>
            {busy && filled
              ? (checkingText ?? 'Got your code. Signing you in…')
              : readsSms
                ? 'Waiting for the text message. The code will be filled in for you, nothing to type.'
                : sms && Platform.OS === 'ios'
                  ? 'When the message arrives, tap the code that appears above your keyboard.'
                  : 'Copy the code from the message, then tap Paste code.'}
          </T>
        </View>
      )}

      <InlineError error={error} />
      {!!attemptsLeft && (
        <T v="small" color="textMuted">
          {attemptsLeft === 1 ? '1 try left' : `${attemptsLeft} tries left`} before you need a new code.
        </T>
      )}
      {notice && !error && (
        <T v="small" color="textMuted">
          {notice}
        </T>
      )}

      {dead ? (
        <Button title="Send a new code" onPress={resend} loading={resending} />
      ) : (
        <>
          <Button title="Verify" onPress={() => submit(code)} loading={busy} disabled={code.length < LENGTH} />
          <Button title="Paste code" icon="clipboard-outline" variant="secondary" onPress={paste} disabled={busy} />
          <Button
            title={wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
            variant="ghost"
            disabled={wait > 0 || busy}
            loading={resending}
            onPress={resend}
          />
        </>
      )}

      <T v="caption" color="textFaint" center>
        Can&apos;t find it? Check the spam folder, and that {to} is right.
      </T>
    </>
  );
}

const styles = StyleSheet.create({
  boxes: { flexDirection: 'row', gap: 8, marginVertical: 8 },
  auto: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.sm },
  box: { flex: 1, height: 72, borderRadius: radius.md, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  // Kept on screen (not hidden with display) so it can hold focus and receive SMS autofill.
  hidden: { position: 'absolute', opacity: 0, width: '100%', height: '100%' },
});
