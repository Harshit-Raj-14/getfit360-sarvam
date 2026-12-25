import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { API_URL, featureOf, isMocked } from '@/lib/config';
import { isOnline, NOT_QUEUED, queueOffline } from '@/lib/offline';
import { ApiError } from './errors';
import { noteChange } from './home';
import { mockRequest, setMockForwarder } from './mock';
import type { AuthPayload } from './types';

interface Tokens {
  /** Empty when none was kept on this phone: the first request then asks for one. */
  accessToken: string;
  refreshToken: string;
  expiresAt: number | null; // unix seconds
}

const TOKENS_KEY = 'af.tokens';

// Readable while the phone is locked (after its first unlock), so a start in the background,
// e.g. for a reminder or a run in progress, does not look like a signed-out phone.
const secure: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

// Secure storage on device; the browser has no keychain, so web falls back to local storage.
const store = {
  get: () => (Platform.OS === 'web' ? AsyncStorage.getItem(TOKENS_KEY) : SecureStore.getItemAsync(TOKENS_KEY, secure)),
  set: (v: string) =>
    Platform.OS === 'web' ? AsyncStorage.setItem(TOKENS_KEY, v) : SecureStore.setItemAsync(TOKENS_KEY, v, secure),
  clear: () =>
    Platform.OS === 'web' ? AsyncStorage.removeItem(TOKENS_KEY) : SecureStore.deleteItemAsync(TOKENS_KEY, secure),
};

let tokens: Tokens | null = null;
let refreshing: Promise<boolean> | null = null;

interface SessionEvents {
  /** The session cannot be refreshed any more: go back to sign-in. */
  onSignedOut?: () => void;
  /** The server reports the account as suspended. */
  onSuspended?: (canReactivate: boolean) => void;
}
let events: SessionEvents = {};
export const setSessionEvents = (e: SessionEvents) => {
  events = e;
};

/**
 * Reads the session kept on this phone. The refresh token does not expire, so the user stays
 * signed in until they sign out. The access token is kept with it, so a start within its
 * lifetime goes straight to the server; without one, or with one that has run out, the first
 * request trades the refresh token for a new one.
 */
export async function loadTokens(): Promise<boolean> {
  try {
    const raw = await store.get();
    const saved = raw ? (JSON.parse(raw) as Partial<Tokens>) : null;
    // A session saved by an older version of the app has no access token: it is asked for.
    tokens = saved?.refreshToken
      ? { accessToken: saved.accessToken ?? '', refreshToken: saved.refreshToken, expiresAt: saved.accessToken ? (saved.expiresAt ?? 0) : 0 }
      : null;
  } catch {
    tokens = null;
  }
  return tokens !== null;
}

/** True while this phone holds a session the server has not rejected. */
export const hasSession = () => tokens !== null;

export async function setSession(payload: AuthPayload) {
  tokens = { accessToken: payload.accessToken, refreshToken: payload.refreshToken, expiresAt: payload.expiresAt };
  await store.set(JSON.stringify(tokens)).catch(() => {});
}

export async function clearSession() {
  tokens = null;
  await store.clear().catch(() => {});
}

/** The API treats a missing field as "not set"; null is not accepted for optional fields. */
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k, v]) => [k, withoutNulls(v)]),
    );
  }
  return value;
}

/** How long a read waits for the server before it counts as unreachable. */
const READ_TIMEOUT_MS = 15_000;

async function send<T>(method: string, path: string, rawBody: unknown, withAuth: boolean, timeoutMs = READ_TIMEOUT_MS): Promise<T> {
  const feature = featureOf(path);
  if (feature && isMocked(feature)) return mockRequest<T>(method, path, rawBody);
  // Signed out, or the session was just found to be over: the server would only refuse a
  // request that needs signing in, so it is not sent. Every screen open as the session ended
  // used to send its own, each one refused.
  if (withAuth && !tokens) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  const body = withoutNulls(rawBody);

  // A read that gets no answer is given up on, so a screen is not left waiting for ever.
  // Writes are left alone: one that is merely slow may still arrive, and must not be sent twice.
  const giveUp = method === 'GET' ? new AbortController() : null;
  const timer = giveUp ? setTimeout(() => giveUp.abort(), timeoutMs) : null;

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      signal: giveUp?.signal,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(withAuth && tokens?.accessToken ? { Authorization: `Bearer ${tokens.accessToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    // A read's answer is read within the same time limit: on a poor connection the start of
    // an answer can arrive and the rest never does, which left the screen waiting on it for
    // ever. A write that got as far as an answer was done, so it must not count as failed.
    text = method === 'GET' ? await res.text() : await res.text().catch(() => '');
  } catch {
    // No internet on the phone, or internet but no answer from the server: said differently to the user.
    throw isOnline() ? new ApiError(0, 'SERVER_UNREACHABLE', 'The server did not answer') : new ApiError(0, 'NETWORK', 'No internet connection');
  } finally {
    if (timer) clearTimeout(timer);
  }

  let json: { data?: unknown; error?: { code?: string; message?: string; details?: unknown } } | null = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON (a proxy's error page): handled as an answer without a body.
  }
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? 'INTERNAL_ERROR', e?.message ?? 'Something went wrong', e?.details);
  }
  return json?.data as T;
}

/** Single-flight refresh: concurrent 401s share one refresh call. */
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    if (!tokens) return false;
    try {
      const payload = await send<AuthPayload>('POST', '/auth/refresh', { refreshToken: tokens.refreshToken }, false);
      await setSession(payload);
      return true;
    } catch (err) {
      // Only a definite rejection ends the session; a network blip does not.
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await clearSession();
        events.onSignedOut?.();
      }
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export interface RequestOptions {
  /** Send the bearer token and handle expiry. Default true. */
  auth?: boolean;
  /** Fail instead of keeping the request for later when offline. Used when sending the outbox itself. */
  noQueue?: boolean;
  /** A read that may take longer than usual (a barcode searched for on the web): how long to wait for it. */
  timeoutMs?: number;
}

/** An access token with less than this left is not used: a new one is waited for. */
const EXPIRED_MS = 30_000;
/** With less than this left, a new access token is asked for in the background, so that no request has to wait for one. */
const REFRESH_EARLY_MS = 10 * 60_000;

export async function request<T>(method: string, path: string, body?: unknown, opts: RequestOptions = {}): Promise<T> {
  const withAuth = opts.auth !== false;

  if (withAuth && tokens && tokens.expiresAt !== null) {
    const left = tokens.expiresAt * 1000 - Date.now();
    if (left < EXPIRED_MS) await refresh();
    // Still good but near its end: this request goes with it, and a new one is fetched meanwhile.
    else if (left < REFRESH_EARLY_MS) void refresh();
  }

  if (method !== 'GET') noteChange(path);

  try {
    return await send<T>(method, path, body, withAuth, opts.timeoutMs);
  } catch (err) {
    if (!(err instanceof ApiError) || !withAuth) throw err;

    if (err.status === 0 && !opts.noQueue) {
      const shown = queueOffline(method, path, body);
      if (shown !== NOT_QUEUED) return shown as T;
    }

    if (err.status === 401 && tokens) {
      if (await refresh()) return send<T>(method, path, body, true, opts.timeoutMs);
      throw err;
    }
    if (err.code === 'ACCOUNT_SUSPENDED') {
      const canReactivate = (err.details as { canReactivate?: boolean } | undefined)?.canReactivate === true;
      events.onSuspended?.(canReactivate);
    }
    throw err;
  }
}

// A mocked feature that writes into a real one (logging a planned meal) goes through the API.
setMockForwarder(request);

export const api = {
  get: <T>(path: string, opts?: RequestOptions) => request<T>('GET', path, undefined, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('POST', path, body ?? {}, opts),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  delete: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('DELETE', path, body, opts),
};
