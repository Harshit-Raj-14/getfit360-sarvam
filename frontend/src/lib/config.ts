import Constants from 'expo-constants';
import { Platform } from 'react-native';

export const FEATURES = [
  'auth',
  'profile',
  'goals',
  'foods',
  'ai',
  'uploads',
  'meals',
  'mealPlans',
  'weight',
  'dashboard',
  'water',
  'exercise',
  'community',
  'shares',
  'settings',
  'reports',
  'dietitian',
  'chat',
] as const;

export type Feature = (typeof FEATURES)[number];

const configuredUrl = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080/api/v1').replace(/\/+$/, '');

/**
 * A full address is used as it is. A path such as "/api/v1" means "through the dev server
 * this app was loaded from", which forwards it to the API (see metro.config.js): in the
 * browser that is the page's own origin; in Expo Go it is the dev server's address.
 */
function resolveApiUrl(): string {
  if (!configuredUrl.startsWith('/') || Platform.OS === 'web') return configuredUrl;
  const host = Constants.expoConfig?.hostUri;
  if (!host) return `http://localhost:8080${configuredUrl}`;
  // Expo's tunnel is served over https; a LAN address is plain http.
  return `${host.includes('.exp.direct') ? 'https' : 'http'}://${host}${configuredUrl}`;
}

export const API_URL = resolveApiUrl();

const mockSetting: string = (process.env.EXPO_PUBLIC_MOCK ?? '').trim();

const mocked = new Set<Feature>(
  mockSetting === 'all'
    ? FEATURES
    : (mockSetting.split(',').map(s => s.trim()).filter(Boolean) as Feature[]),
);

export const isMocked = (feature: Feature) => mocked.has(feature);
export const anyMocked = mocked.size > 0;
export const allMocked = mocked.size === FEATURES.length;
/** The web version anyone can try without an account (build-guest.js). */
export const isGuest = process.env.EXPO_PUBLIC_GUEST === '1';

// First path segment → feature. As the server ships a router, drop its name from EXPO_PUBLIC_MOCK.
const PATH_FEATURE: Record<string, Feature> = {
  auth: 'auth',
  profile: 'profile',
  goals: 'goals',
  foods: 'foods',
  // Picks of the day are foods, and the feature switches come with them.
  picks: 'foods',
  ai: 'ai',
  uploads: 'uploads',
  meals: 'meals',
  'meal-plans': 'mealPlans',
  weight: 'weight',
  dashboard: 'dashboard',
  water: 'water',
  exercise: 'exercise',
  community: 'community',
  shares: 'shares',
  // A run logs an activity, so it is served from the same place.
  runs: 'exercise',
  settings: 'settings',
  reports: 'reports',
  dietitian: 'dietitian',
  // Dietitian referral codes.
  referrals: 'dietitian',
  chat: 'chat',
};

export function featureOf(path: string): Feature | undefined {
  return PATH_FEATURE[path.split('?')[0].split('/').filter(Boolean)[0]];
}
