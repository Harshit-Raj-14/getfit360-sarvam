import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

// Reading the sign-in code out of our own text message on Android, with no SMS permission:
// Google Play services hands the app a message only when it ends with this app's signature
// (the server adds it), so the app never sees any other message.
//
// iPhones do not let an app read messages; there the keyboard offers the code and one tap
// fills it. Everything here does nothing on iOS, on web and in Expo Go.

type OtpVerify = typeof import('@pushpendersingh/react-native-otp-verify');

function load(): OtpVerify | null {
  if (Platform.OS !== 'android') return null;
  // The module is not part of Expo Go; asking for it there is reported as an error.
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@pushpendersingh/react-native-otp-verify');
  } catch {
    return null;
  }
}

/** True where the app can read its own code message and fill it in: an installed Android build. */
export const canReadSmsCode = () => load() !== null;

let signature: Promise<string | undefined> | null = null;

/**
 * This app's 11-character signature, sent along when asking for a phone code so the
 * server can end the message with it. Undefined where codes cannot be read automatically.
 */
export function getSmsAppHash(): Promise<string | undefined> {
  signature ??= (async () => {
    try {
      return (await load()?.getAppSignature()) || undefined;
    } catch {
      return undefined;
    }
  })();
  return signature;
}

/**
 * Waits (up to five minutes) for our code message and passes its code on. Returns a
 * function that stops waiting. Call it again after asking for another code: each wait
 * catches one message.
 */
export function listenForSmsCode(length: number, onCode: (code: string) => void): () => void {
  const otp = load();
  if (!otp) return () => {};

  let stopped = false;
  let subscription: unknown;
  try {
    subscription = otp.addSmsListener(message => {
      if (stopped || message.status !== 'success' || !message.message) return;
      const code = otp.extractOtp(message.message, length);
      if (code) onCode(code);
    });
    otp.startSmsRetriever().catch(() => {});
  } catch {
    // Play services missing or too old: the user types the code instead.
  }

  return () => {
    stopped = true;
    try {
      if (typeof subscription === 'function') subscription();
      else (subscription as { remove?: () => void } | undefined)?.remove?.();
      otp.removeSmsListener().catch(() => {});
    } catch {
      // Nothing was listening.
    }
  };
}
