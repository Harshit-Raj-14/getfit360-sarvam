import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { defaultShouldDehydrateQuery, focusManager, QueryClient, useQueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { type ErrorBoundaryProps, Stack, useRouter, useSegments } from 'expo-router';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { request } from '@/api/client';
import { ApiError } from '@/api/errors';
import { AuthProvider, type AuthStatus, useAuth } from '@/auth/AuthContext';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ReminderSync } from '@/components/ReminderSync';
import { StepSync } from '@/components/StepSync';
import { Toast } from '@/components/Toast';
import { ErrorState } from '@/components/ui';
import { CalorieGoalWatch } from '@/components/CalorieGoalWatch';
import { Celebration } from '@/components/Celebration';
import { useWaterActions } from '@/hooks/queries';
import { allMocked } from '@/lib/config';
import { today } from '@/lib/dates';
import { clearMode, loadMode, useMode } from '@/lib/mode';
import { loadLastDay } from '@/lib/lastDay';
import { initOffline } from '@/lib/offline';
import { restored as runRestored, useTracking } from '@/lib/runTracker';
import { clearPendingReferral, getPendingReferral } from '@/lib/referral';
import { initChatPush, onChatPush } from '@/lib/chatPush';
import { initNotifications, onReminder, registerPushToken } from '@/lib/reminders';
import { loadGulp } from '@/lib/sounds';
import { FONTS, useTheme } from '@/theme';

initNotifications();
// So a chat message's push can be answered ("it has arrived") even with the app in the background.
initChatPush();
// Made ready as the app opens, so the gulp is there for the very first tap on a water button.
loadGulp();
// Read back as the app opens, so Today has something to show before the server answers.
loadLastDay();

/** The glass a water reminder's "I drank a glass" button logs. */
const REMINDER_GLASS_ML = 250;

// Answers are kept for minutes at a time (see hooks/queries.ts), so what is on screen is
// looked at again when the app comes back to the front: whatever has gone stale is asked for
// again. A browser tells of this by itself; on a phone it is the app becoming active.
if (Platform.OS !== 'web') {
  focusManager.setEventListener(setFocused => {
    const sub = AppState.addEventListener('change', state => setFocused(state === 'active'));
    return () => sub.remove();
  });
}

/** How long answers from the server are kept on the phone for offline use. */
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Bump to throw away caches written by an older, incompatible version of the app. */
const CACHE_VERSION = '2';
// Saving the cache means turning all of it into text, on the same thread that draws the
// screen. It is done at most every couple of seconds, and what is of little use offline is left
// out to keep it small: ratings and search results, comment threads, the charts, the ideas,
// and the calendars of months gone by.
const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'af.cache.v1', throttleTime: 2000 });
const NOT_KEPT = new Set(['foods/ratings', 'foods/rating', 'foods/search', 'community/comments']);
const NEVER_KEPT = new Set(['dashboard/trends', 'foods/ideas']);

/** Whether an answer is written to the phone, by its name. */
function isKept(key: readonly unknown[]): boolean {
  const kind = `${key[0]}/${key[1]}`;
  if (NEVER_KEPT.has(kind)) return false;
  // The unsearched lists (third part of the name empty) are kept: they are what shows offline.
  if (NOT_KEPT.has(kind)) return key[2] === '';
  // Of the calendars, only the stretches that end today: the week strip and this month.
  if (kind === 'goals/progress') return key[3] === today();
  return true;
}

/** The only place each account state is allowed to be. */
const HOME: Record<Exclude<AuthStatus, 'loading' | 'ready'>, string> = {
  signedOut: '(auth)',
  suspended: 'reactivate',
  needsOnboarding: 'onboarding',
};

// A dietitian's account has two faces (see lib/mode.ts). Both the everyday tabs and the practice
// tabs have a first page at "/", so each is always named by its group here.
const SELF_HOME = '/(tabs)';
const PRACTICE_HOME = '/(dietitian)';
/**
 * The only places dietitian mode may be: the practice, its pushed screens, the chats and the
 * chooser, plus the food search (and a food's rating page) that a plan being built picks its foods from.
 */
const PRACTICE_GROUPS = new Set(['(dietitian)', 'dietitian', 'chat', 'mode', 'log', 'ratings']);
/** Screens made for a practice: nobody may be on them outside dietitian mode. */
const PRACTICE_ONLY = new Set(['(dietitian)', 'dietitian', 'mode']);

/** Sends everyone to where their account state lets them be. True while a dietitian's kept choice of mode is still being read. */
function useAuthGate(): boolean {
  const { status, user } = useAuth();
  const { loaded, mode } = useMode();
  const segments = useSegments();
  const router = useRouter();
  const group = segments[0] as string | undefined;
  // Set only for a signed-in account that may use dietitian mode; everyone else never meets the modes.
  const dietitianId = (status === 'ready' || status === 'needsOnboarding') && user?.isDietitian ? user.id : null;

  useEffect(() => {
    // The next person to sign in on this phone is asked afresh.
    if (status === 'signedOut') clearMode();
  }, [status]);

  useEffect(() => {
    if (dietitianId) loadMode(dietitianId);
  }, [dietitianId]);

  useEffect(() => {
    if (status === 'loading') return;
    // The privacy policy and the terms are for everyone, signed in or not: Android can open the policy on its own.
    if (group === 'privacy' || group === 'terms') return;
    if (status === 'signedOut' || status === 'suspended') {
      const home = HOME[status];
      if (group !== home) router.replace(home === '(auth)' ? '/sign-in' : `/${home}`);
      return;
    }

    if (dietitianId) {
      if (!loaded) return;
      if (mode === null) {
        if (group !== 'mode') router.replace('/mode');
        return;
      }
      // Her practice needs no answers about herself, so her own onboarding does not stand in the way.
      if (mode === 'dietitian') {
        if (!group || !PRACTICE_GROUPS.has(group)) router.replace(PRACTICE_HOME);
        return;
      }
    }

    // From here on it is the app as everyone has it: a normal user, or a dietitian tracking for herself.
    const choosing = !!dietitianId && group === 'mode';
    if (status === 'needsOnboarding') {
      if (group !== HOME.needsOnboarding && !choosing) router.replace(`/${HOME.needsOnboarding}`);
      return;
    }
    const strayed = !!group && PRACTICE_ONLY.has(group) && !choosing;
    if (group === '(auth)' || group === 'reactivate' || group === 'onboarding' || strayed) router.replace(SELF_HOME);
  }, [status, group, router, dietitianId, loaded, mode]);

  return !!dietitianId && !loaded;
}

/** Opens the right screen when a water reminder arrives or is tapped. */
function useReminderRouting(ready: boolean, userId: string | undefined) {
  const router = useRouter();
  const { add } = useWaterActions();
  const logGlass = add.mutate;
  useEffect(() => {
    if (!ready) return;
    if (userId) registerPushToken(userId);
    return onReminder(
      route => router.push(route),
      // Answered from the reminder itself: the glass is logged, which also moves the next reminder on.
      () => logGlass({ amountMl: REMINDER_GLASS_ML, logDate: today() }),
    );
  }, [ready, userId, router, logGlass]);
}

/** While signed in: a chat push confirms delivery, refreshes the chat on screen, and opens the conversation when tapped. */
function useChatPush(signedIn: boolean) {
  const router = useRouter();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!signedIn) return;
    return onChatPush(queryClient, userId => router.push({ pathname: '/chat/[userId]', params: { userId } }));
  }, [signedIn, router, queryClient]);
}

/**
 * A referral link opened before signing in or finishing the first-run questions left its code
 * behind (lib/referral.ts). Once the everyday tabs are reached, it is offered once.
 */
function usePendingReferral(ready: boolean) {
  const router = useRouter();
  const group = useSegments()[0] as string | undefined;
  const home = ready && group === '(tabs)';
  useEffect(() => {
    if (!home) return;
    let live = true;
    getPendingReferral().then(code => {
      if (!live || !code) return;
      // Taken now, so it is offered only once whatever the person does with it.
      clearPendingReferral();
      router.push({ pathname: '/join/[code]', params: { code } });
    });
    return () => {
      live = false;
    };
  }, [home, router]);
}

/**
 * A run or walk still being tracked when the app is opened (it went on after the app was closed,
 * or the user tapped its notification) is shown straight away, and again whenever the app
 * comes back to the front away from it.
 */
function useOpenTrackedRun(ready: boolean) {
  const router = useRouter();
  const group = useSegments()[0] as string | undefined;
  const { mode } = useMode();
  const tracking = useTracking().status !== 'idle';
  const [read, setRead] = useState(false);
  /** Counts the times the app has come back to the front from the background. */
  const [visit, setVisit] = useState(0);
  const openedOn = useRef(-1);
  useEffect(() => {
    let live = true;
    runRestored.then(() => live && setRead(true));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let away = false;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') away = true;
      else if (state === 'active' && away) {
        away = false;
        setVisit(n => n + 1);
      }
    });
    return () => sub.remove();
  }, []);
  // Only once the account's own screens are reached: the run screen is not part of a practice.
  const home = ready && read && mode !== 'dietitian' && (group === '(tabs)' || group === 'run');
  useEffect(() => {
    if (!home || !tracking || openedOn.current === visit) return;
    // Once per visit, so the user can still leave the run screen while the run goes on.
    openedOn.current = visit;
    if (group !== 'run') router.push('/run');
  }, [home, tracking, visit, group, router]);
}

function RootNavigator() {
  const { c, isDark } = useTheme();
  const { status, user } = useAuth();
  const readingMode = useAuthGate();
  useReminderRouting(status === 'ready', user?.id);
  useChatPush(status === 'ready' || status === 'needsOnboarding');
  usePendingReferral(status === 'ready');
  useOpenTrackedRun(status === 'ready');

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {status === 'ready' && <StepSync />}
      {status === 'ready' && <ReminderSync />}
      {status === 'ready' && <CalorieGoalWatch />}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="reactivate" options={{ animation: 'fade' }} />
        <Stack.Screen name="mode" options={{ animation: 'fade' }} />
        <Stack.Screen name="(dietitian)" options={{ animation: 'fade' }} />
        <Stack.Screen name="dietitian/add" options={{ presentation: 'modal' }} />
        <Stack.Screen name="log/index" options={{ presentation: 'modal' }} />
        <Stack.Screen name="weight" options={{ presentation: 'modal' }} />
        <Stack.Screen name="call" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
      </Stack>
      {(status === 'loading' || readingMode) && (
        <View style={[StyleSheet.absoluteFill, styles.splash, { backgroundColor: c.bg }]}>
          <ActivityIndicator color={c.brand} />
        </View>
      )}
    </View>
  );
}

/**
 * Shown in place of any screen that breaks while drawing, instead of a blank or a red page.
 * What broke is of no use to the user, so only the way out is offered.
 */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  const { c } = useTheme();
  return (
    <View style={[styles.splash, { flex: 1, backgroundColor: c.bg }]}>
      <ErrorState error={null} onRetry={retry} placed />
    </View>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 30_000,
          // Kept in memory as long as it is kept on the phone, or it could not be saved.
          gcTime: CACHE_MAX_AGE_MS,
          // Retrying a rejected request never helps; retry only when the network failed.
          retry: (count, err) => count < 2 && err instanceof ApiError && err.status === 0,
          // The all-demo setup never touches the network, so it must not wait for one.
          networkMode: allMocked ? 'always' : 'online',
        },
        // Writes always run: the API client itself keeps them for later when offline.
        mutations: { networkMode: 'always' },
      },
    });
    initOffline(client, (method, path, body) => request(method, path, body, { noQueue: true }), !allMocked);
    return client;
  });
  // The app's font. Built into the app on phones, so this is quick there; the web has to fetch
  // it. Nothing is drawn until it is in, so text never shows in one font and then jumps to
  // another. If it fails, the app goes on in the phone's own font.
  const [fontsLoaded, fontError] = useFonts(FONTS);
  if (!fontsLoaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{
            persister,
            maxAge: CACHE_MAX_AGE_MS,
            buster: CACHE_VERSION,
            // The unsearched lists (third part of the key empty) are kept: they are what shows offline.
            dehydrateOptions: {
              shouldDehydrateQuery: q => defaultShouldDehydrateQuery(q) && isKept(q.queryKey),
            },
          }}
        >
          <AuthProvider>
            <RootNavigator />
            <OfflineBanner />
            <Toast />
            <Celebration />
          </AuthProvider>
        </PersistQueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  splash: { alignItems: 'center', justifyContent: 'center' },
});
