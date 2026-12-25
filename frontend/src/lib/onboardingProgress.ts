import AsyncStorage from '@react-native-async-storage/async-storage';

// Which onboarding question a new user is on, kept on the phone. Someone who closes the app on
// the very first question has answered nothing yet, and may well have signed in with the wrong
// email: the app then opens on the sign-in screen rather than back in the questions.

const KEY = 'af.onboardingStep.v1';

/** Notes the question a user is on: 0 is the first. */
export function noteOnboardingStep(userId: string, step: number): void {
  AsyncStorage.setItem(KEY, JSON.stringify({ userId, step })).catch(() => {});
}

/** True when this user has not gone past the first question (or never reached the questions). */
export async function onFirstOnboardingQuestion(userId: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as { userId?: string; step?: number }) : null;
    return saved?.userId !== userId || !saved.step;
  } catch {
    return false;
  }
}

export function clearOnboardingStep(): void {
  AsyncStorage.removeItem(KEY).catch(() => {});
}
