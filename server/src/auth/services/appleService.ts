import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { env } from '../../lib/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { RequestMeta } from './authEvents';
import { AuthPayload, createSession } from './sessionService';
import { userForProvider } from './userService';

// Apple's public signing keys: fetched once and cached, refreshed when Apple rotates them.
const appleKeys = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));
const APPLE_ISSUER = 'https://appleid.apple.com';

const rejected = () => new AppError(401, 'APPLE_TOKEN_INVALID', 'Apple sign-in failed. Please try again');

/**
 * The iPhone app gets an identity token from "Sign in with Apple" and sends it here. We
 * check that Apple signed it and that it was issued for our own app. As with Google, no
 * code is sent.
 *
 * Apple gives the user's name to the app only the first time they sign in, and never in
 * the token, so the app passes it along; it is used only to pre-fill a new profile.
 */
export async function signInWithApple(
  identityToken: string,
  nonce: string | undefined,
  fullName: string | undefined,
  meta: RequestMeta,
): Promise<AuthPayload> {
  if (env.APPLE_CLIENT_IDS.length === 0) {
    throw new AppError(503, 'APPLE_NOT_CONFIGURED', 'Apple sign-in is not available');
  }

  let claims: JWTPayload;
  try {
    ({ payload: claims } = await jwtVerify(identityToken, appleKeys, {
      issuer: APPLE_ISSUER,
      audience: env.APPLE_CLIENT_IDS,
    }));
  } catch (err) {
    logger.info({ reason: (err as Error).message }, 'Apple identity token rejected');
    throw rejected();
  }

  if (!claims.sub) throw rejected();
  if (nonce !== undefined && claims.nonce !== nonce) throw rejected();

  // Apple sends email_verified as true or "true". An unverified email is not used to
  // find an existing account. A "hide my email" address is a working, verified address.
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  const email = verified && typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null;

  const { user, created } = await userForProvider('apple', {
    sub: claims.sub,
    email: email || null,
    name: fullName?.trim() || null,
  });
  return createSession(user, 'apple', meta, created);
}
