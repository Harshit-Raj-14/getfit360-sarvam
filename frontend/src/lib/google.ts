import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { ApiError } from '@/api/errors';

// The WEB client ID is what Supabase checks the ID token's audience against,
// so it is the one passed as webClientId even on Android and iOS.
const WEB_CLIENT_ID: string | undefined = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || undefined;
const IOS_CLIENT_ID: string | undefined = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined;

const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

const unavailable = (message: string) => new ApiError(0, 'GOOGLE_UNAVAILABLE', message);

/**
 * Opens Google's native account picker and returns an ID token for POST /auth/google,
 * or null if the user backed out. Needs a development build: the Google module is not
 * part of Expo Go, so it is loaded only when called.
 */
export async function getGoogleIdToken(): Promise<string | null> {
  if (Platform.OS === 'web') throw unavailable('Google sign-in is available in the Android and iOS app.');
  if (!WEB_CLIENT_ID) throw unavailable('Google sign-in is not set up yet: the Google client ID is missing from the app config.');

  const needsBuild = unavailable('Google sign-in needs the installed app; it does not run in Expo Go. Use Developer sign-in here.');
  // Asking for the module in Expo Go is reported as an error by the system before it can be caught.
  if (inExpoGo) throw needsBuild;

  let google: typeof import('@react-native-google-signin/google-signin');
  try {
    // Loaded on demand: the native module is missing in Expo Go and on web.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    google = require('@react-native-google-signin/google-signin');
  } catch {
    throw needsBuild;
  }

  const { GoogleSignin, isSuccessResponse } = google;
  GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, iosClientId: IOS_CLIENT_ID });
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

  const response = await GoogleSignin.signIn();
  if (!isSuccessResponse(response)) return null;
  if (!response.data.idToken) throw unavailable('Google did not return a sign-in token. Please try again.');
  return response.data.idToken;
}

/** Forgets the Google account chosen on this phone. Never fails: signing out must always work. */
export async function signOutOfGoogle(): Promise<void> {
  if (Platform.OS === 'web' || inExpoGo || !WEB_CLIENT_ID) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const google: typeof import('@react-native-google-signin/google-signin') = require('@react-native-google-signin/google-signin');
    google.GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, iosClientId: IOS_CLIENT_ID });
    await google.GoogleSignin.signOut();
  } catch {
    // Not signed in with Google, or the module is not in this build.
  }
}
