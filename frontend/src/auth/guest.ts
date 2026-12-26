import { api, setSession } from '@/api/client';
import type { AuthPayload, OnboardingInput } from '@/api/types';

// The guest version of the web app (EXPO_PUBLIC_GUEST, see build-guest.js) opens on the home
// screen with a sample profile and two weeks of sample days, all kept in this browser.

const SAMPLE: OnboardingInput = {
  dateOfBirth: '1998-06-15',
  sex: 'other',
  heightCm: 168,
  weightKg: 68,
  activityLevel: 'light',
  dietPreference: 'vegetarian',
  unitSystem: 'metric',
  timezone: 'Asia/Kolkata',
  goal: { goalType: 'maintain' },
  waterGoalMl: 2500,
  acceptedTerms: true,
};

export async function startGuest() {
  await setSession(await api.post<AuthPayload>('/auth/google', { idToken: 'guest' }, { auth: false }));
  await api.post('/profile/onboarding', SAMPLE);
  await api.patch('/profile', { firstName: 'Guest' });
}
