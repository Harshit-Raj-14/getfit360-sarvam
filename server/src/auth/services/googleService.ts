import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { env } from '../../lib/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { RequestMeta } from './authEvents';
import { AuthPayload, createSession } from './sessionService';
import { userForProvider } from './userService';

// Google's public signing keys: fetched once and cached, refreshed when Google rotates them.
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

const rejected = () => new AppError(401, 'GOOGLE_TOKEN_INVALID', 'Google sign-in failed. Please try again');

/**
 * The app gets a Google ID token natively and sends it here. We check that Google signed
 * it, that it was issued for one of our own client IDs, and that Google has verified the
 * email. Google has then done what a code does for an email address, so no code is sent.
 */
export async function signInWithGoogle(idToken: string, nonce: string | undefined, meta: RequestMeta): Promise<AuthPayload> {
  if (env.GOOGLE_CLIENT_IDS.length === 0) {
    throw new AppError(503, 'GOOGLE_NOT_CONFIGURED', 'Google sign-in is not available');
  }

  let claims: JWTPayload;
  try {
    ({ payload: claims } = await jwtVerify(idToken, googleKeys, {
      issuer: GOOGLE_ISSUERS,
      audience: env.GOOGLE_CLIENT_IDS,
    }));
  } catch (err) {
    logger.info({ reason: (err as Error).message }, 'Google ID token rejected');
    throw rejected();
  }

  if (nonce !== undefined && claims.nonce !== nonce) throw rejected();
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (!claims.sub || !email || claims.email_verified !== true) throw rejected();

  const { user, created } = await userForProvider('google', {
    sub: claims.sub,
    email,
    name: typeof claims.name === 'string' ? claims.name : null,
  });
  return createSession(user, 'google', meta, created);
}
