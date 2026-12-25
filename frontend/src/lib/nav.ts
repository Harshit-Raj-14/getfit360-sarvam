import { router } from 'expo-router';

/** Leaves a screen after saving: back to where the user came from, or home when the app was opened straight onto it. */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
