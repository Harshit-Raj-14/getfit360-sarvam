import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Linking from 'expo-linking';
import { useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { api, clearSession, hasSession, loadTokens, setSession, setSessionEvents } from '@/api/client';
import { ApiError } from '@/api/errors';
import { homeStillGood, trackHome } from '@/api/home';
import type { AuthPayload, AuthUser, Home, Me, OtpSent, OtpTarget, Profile } from '@/api/types';
import { keepHome } from '@/hooks/queries';
import { startGuest } from '@/auth/guest';
import { removeCoachVoice } from '@/lib/coachVoice';
import { anyMocked, isGuest, isMocked } from '@/lib/config';
import { today } from '@/lib/dates';
import { signOutOfGoogle } from '@/lib/google';
import { clearAutoScan } from '@/lib/autoScan';
import { clearLastDay } from '@/lib/lastDay';
import { clearMealPhotos } from '@/lib/mealPhotos';
import { clearOnboardingStep, onFirstOnboardingQuestion } from '@/lib/onboardingProgress';
import { closeRuns, openRuns } from '@/lib/runs';
import { clearOutbox, syncOutbox } from '@/lib/offline';
import { unregisterPushToken } from '@/lib/reminders';
import { getSmsAppHash } from '@/lib/smsCode';

/** The last user and profile the server returned, so the app can open without a connection. */
const ME_KEY = 'af.me.v1';

/** Sent with every sign-in so the server can tell a user's sessions apart. */
const device = {
  platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web',
  model: Device.modelName ?? undefined,
  appVersion: Constants.expoConfig?.version,
};

/** A phone code request carries this app's signature, so Android can read the code from the message. */
async function codeRequest(target: OtpTarget) {
  if (target.channel === 'phone') return { ...target, appHash: await getSmsAppHash() };
  // An email request says where this app's code screen is, so the email's button can open it
  // with the code already in. A browser has no such address.
  return Platform.OS === 'web' ? target : { ...target, returnUrl: Linking.createURL('/verify') };
}

export type AuthStatus = 'loading' | 'signedOut' | 'suspended' | 'needsOnboarding' | 'ready';

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  profile: Profile | null;
  sendOtp: (target: OtpTarget) => Promise<OtpSent>;
  verifyOtp: (target: OtpTarget, token: string) => Promise<void>;
  /** Sends a code to an email / phone number the signed-in user wants to add to their account. */
  sendContactOtp: (target: OtpTarget) => Promise<OtpSent>;
  /** Adds that email / phone number to the account once its code checks out. */
  verifyContactOtp: (target: OtpTarget, token: string) => Promise<void>;
  signInWithGoogle: (idToken: string, nonce?: string) => Promise<void>;
  /** iPhone only. `fullName` is what Apple gave the app, on a first sign-in. */
  signInWithApple: (identityToken: string, nonce: string, fullName?: string) => Promise<void>;
  /** Re-reads the user and profile from the API, e.g. after onboarding. */
  reload: () => Promise<void>;
  /** Takes the profile as the server just answered it, after an edit: nothing is asked for again. */
  keepProfile: (profile: Profile) => void;
  signOut: () => Promise<void>;
  /**
   * "Delete account" in the app. The server closes the account and signs every device out;
   * nothing is erased, and signing in again offers to restore it.
   */
  deleteAccount: (reason?: string) => Promise<void>;
  reactivate: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/**
 * Ends a sign-in that never got past the first onboarding question, as the app opens. The
 * server is told if it answers quickly; opening the sign-in screen does not wait on it.
 */
async function dropUnfinishedSignIn() {
  await Promise.race([api.post('/auth/logout', undefined, { noQueue: true }).catch(() => {}), new Promise(resolve => setTimeout(resolve, 3000))]);
  await clearSession();
  await signOutOfGoogle();
  await AsyncStorage.removeItem(ME_KEY).catch(() => {});
  clearOnboardingStep();
}

function statusOf(user: AuthUser | null): AuthStatus {
  if (!user) return 'signedOut';
  if (user.status === 'suspended') return 'suspended';
  return user.onboardingCompleted ? 'ready' : 'needsOnboarding';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const reset = useCallback(() => {
    setUser(null);
    setProfile(null);
    queryClient.clear();
    clearOutbox();
    // Meal photos, and meals found by auto-scan, are kept on this phone for the account that took them.
    clearMealPhotos();
    clearAutoScan();
    clearLastDay();
    clearOnboardingStep();
    AsyncStorage.removeItem(ME_KEY).catch(() => {});
    void removeCoachVoice();
  }, [queryClient]);

  // The account's runs: opened for whoever is signed in. Sending one also logs an activity.
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) return closeRuns();
    openRuns(userId, () => {
      queryClient.invalidateQueries({ queryKey: ['exercise'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['goals', 'progress'] });
    });
  }, [userId, queryClient]);

  /**
   * Who is signed in, from the server. With a real server this is one request that also
   * brings what the app opens with (the day, water, settings, ...), each part filed where its
   * own screen looks for it. A server from before that request existed, and the demo data,
   * are asked the old way.
   */
  const readMe = useCallback(async (): Promise<Me> => {
    if (anyMocked) return api.get<Me>('/auth/me');
    const asked = api.get<Home>(`/home?date=${today()}`);
    // Noted before anything else runs, so that the screens now opening wait for it.
    trackHome(asked);
    try {
      const home = await asked;
      // Not kept when something was changed meanwhile: what the server has now is newer.
      if (homeStillGood()) keepHome(queryClient, home);
      return home.me;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return api.get<Me>('/auth/me');
      throw err;
    }
  }, [queryClient]);

  const reload = useCallback(async () => {
    const me = await readMe();
    let nextProfile = me.profile;
    let nextUser = me.user;
    // While the server's profile router is still mocked, the mock owns onboarding state.
    if (isMocked('profile') && !isMocked('auth')) {
      nextProfile = await api.get<Profile | null>('/profile');
      nextUser = { ...me.user, onboardingCompleted: !!nextProfile?.onboardingCompletedAt };
    }
    setUser(nextUser);
    setProfile(nextProfile);
    AsyncStorage.setItem(ME_KEY, JSON.stringify({ user: nextUser, profile: nextProfile })).catch(() => {});
    // The server is reachable and the session is good: send anything logged while offline.
    syncOutbox();
  }, [readMe]);

  useEffect(() => {
    setSessionEvents({
      onSignedOut: reset,
      onSuspended: canReactivate =>
        setUser(u => (u ? { ...u, status: 'suspended', canReactivate } : u)),
    });

    (async () => {
      try {
        if (!(await loadTokens())) {
          if (!isGuest) return;
          await startGuest();
        }

        // Open straight away as the user last signed in on this phone, then catch up with
        // the server. Only the server rejecting the session itself signs the user out (the
        // API client does that through onSignedOut); no connection or a server fault does not.
        const saved = await AsyncStorage.getItem(ME_KEY).catch(() => null);
        if (saved) {
          const me = JSON.parse(saved) as Me;
          // Closed on the first onboarding question, with nothing answered: it opens on sign-in,
          // so an email or account entered by mistake can be changed. A dietitian may never do
          // their own onboarding, so they are left signed in.
          if (!me.user.onboardingCompleted && !me.user.isDietitian && (await onFirstOnboardingQuestion(me.user.id))) {
            await dropUnfinishedSignIn();
            return;
          }
          setUser(me.user);
          setProfile(me.profile);
          setLoading(false);
        }
        await reload();
      } catch {
        // Signed in but nothing saved to show, and the server could not be reached or would
        // not answer: there is no account state to open with, so start from sign-in.
        if (hasSession() && !(await AsyncStorage.getItem(ME_KEY).catch(() => null))) await clearSession();
      } finally {
        setLoading(false);
      }
    })();
  }, [reload, reset]);

  const completeLogin = useCallback(
    async (payload: AuthPayload) => {
      await setSession(payload);
      queryClient.clear();
      if (payload.user.status === 'suspended') {
        setUser(payload.user);
        setProfile(null);
        return;
      }
      try {
        await reload();
      } catch (err) {
        // The session is good and saved; only what the app opens with did not come (no answer,
        // or a server fault). Failing here would leave the user on the code screen with a code
        // that is already used, so open with who they are and catch up in a moment. A rejected
        // session (401/403) is a real failure and is passed on.
        if (err instanceof ApiError && err.status !== 0 && err.status < 500) throw err;
        setUser(payload.user);
        setProfile(null);
        setTimeout(() => reload().catch(() => {}), 3000);
      }
    },
    [queryClient, reload],
  );

  const value = useMemo<AuthState>(
    () => ({
      status: loading ? 'loading' : statusOf(user),
      user,
      profile,
      reload,
      keepProfile: next => {
        setProfile(next);
        if (user) AsyncStorage.setItem(ME_KEY, JSON.stringify({ user, profile: next })).catch(() => {});
      },
      sendOtp: async target => api.post<OtpSent>('/auth/otp/send', await codeRequest(target), { auth: false }),
      // noQueue: a code cannot be asked for or checked later, so these fail when offline.
      sendContactOtp: async target => api.post<OtpSent>('/auth/identity/otp/send', await codeRequest(target), { noQueue: true }),
      verifyContactOtp: async (target, token) => {
        await api.post('/auth/identity/otp/verify', { ...target, token }, { noQueue: true });
        await reload();
      },
      verifyOtp: async (target, token) => {
        await completeLogin(await api.post<AuthPayload>('/auth/otp/verify', { ...target, token, device }, { auth: false }));
      },
      signInWithGoogle: async (idToken, nonce) => {
        await completeLogin(await api.post<AuthPayload>('/auth/google', { idToken, nonce, device }, { auth: false }));
      },
      signInWithApple: async (identityToken, nonce, fullName) => {
        await completeLogin(
          await api.post<AuthPayload>('/auth/apple', { identityToken, nonce, fullName, device }, { auth: false }),
        );
      },
      signOut: async () => {
        await unregisterPushToken();
        await api.post('/auth/logout').catch(() => {});
        await clearSession();
        // So the next "Continue with Google" asks which account to use.
        await signOutOfGoogle();
        reset();
      },
      deleteAccount: async reason => {
        await unregisterPushToken();
        // noQueue: this must reach the server now, or it has not happened.
        await api.post('/auth/account/suspend', reason ? { reason } : {}, { noQueue: true });
        await clearSession();
        await signOutOfGoogle();
        reset();
      },
      reactivate: async () => {
        await api.post('/auth/account/reactivate');
        await reload();
      },
    }),
    [loading, user, profile, reload, completeLogin, reset],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Unit system for display; metric until the profile says otherwise. */
export function useUnits() {
  return useAuth().profile?.unitSystem ?? 'metric';
}
