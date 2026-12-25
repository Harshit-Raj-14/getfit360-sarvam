import { errors, jwtVerify, JWTPayload, SignJWT } from 'jose';
import { env } from '../../lib/env';
import { properties } from '../../lib/properties';
import { AppError } from '../../lib/errors';

// Access tokens: short-lived, signed by us, checked without a database read. What keeps a
// user signed in is the session's refresh token (sessionService.ts), not this.

export interface AuthUser {
  id: string;
  email: string | null;
  phone: string | null;
  sessionId: string;
}

const ISSUER = 'getfit360';
const AUDIENCE = 'getfit360-app';
const ALG = 'HS256';
const secret = new TextEncoder().encode(env.AUTH_JWT_SECRET);

export interface AccessToken {
  token: string;
  expiresIn: number; // seconds
  expiresAt: number; // unix seconds
}

export async function signAccessToken(user: AuthUser): Promise<AccessToken> {
  const expiresIn = (await properties()).ACCESS_TOKEN_TTL_MIN * 60;
  const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
  const token = await new SignJWT({ email: user.email, phone: user.phone, sid: user.sessionId })
    .setProtectedHeader({ alg: ALG })
    .setSubject(user.id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(secret);
  return { token, expiresIn, expiresAt };
}

export async function verifyAccessToken(token: string): Promise<AuthUser> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: AUDIENCE, algorithms: [ALG] }));
  } catch (err) {
    if (err instanceof errors.JWTExpired) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired');
    }
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid access token');
  }

  if (!payload.sub || typeof payload.sid !== 'string') {
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid access token');
  }

  return {
    id: payload.sub,
    email: (payload.email as string) || null,
    phone: (payload.phone as string) || null,
    sessionId: payload.sid,
  };
}
