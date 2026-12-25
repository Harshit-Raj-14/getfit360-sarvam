import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

export interface AppleSignIn {
  /** What POST /auth/apple checks: a token signed by Apple for this app. */
  identityToken: string;
  /** Sent to Apple and to our server, which checks the token carries the same one. */
  nonce: string;
  /** Apple gives the name only the first time someone signs in to this app. */
  fullName?: string;
}

/** "Sign in with Apple" exists on iPhones and iPads only. */
export const appleSignInSupported = Platform.OS === 'ios';

/**
 * Shows Apple's sign-in sheet and returns what the server needs, or null if the user
 * closed the sheet.
 */
export async function getAppleSignIn(): Promise<AppleSignIn | null> {
  const nonce = Crypto.randomUUID();
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce,
    });
    if (!credential.identityToken) throw new Error('Apple did not return a sign-in token. Please try again.');

    const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ');
    return { identityToken: credential.identityToken, nonce, fullName: name || undefined };
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw err;
  }
}
