import { router } from 'expo-router';
import React, { useCallback } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { OnboardingFlow } from '@/components/OnboardingFlow';
import { useOnboarding, useUpdateProfile } from '@/hooks/queries';
import { clearOnboardingStep, noteOnboardingStep } from '@/lib/onboardingProgress';

/** The first-run questions, answered by a new user for themselves. The questions are in OnboardingFlow. */
export default function Onboarding() {
  const { user, reload, signOut } = useAuth();
  const onboarding = useOnboarding();
  const updateProfile = useUpdateProfile();
  const userId = user?.id;
  // Remembered, so that an app closed on the first question opens on sign-in: see onboardingProgress.
  const noteStep = useCallback((step: number) => userId && noteOnboardingStep(userId, step), [userId]);

  return (
    <OnboardingFlow
      onSubmit={async input => {
        await onboarding.mutateAsync(input);
        clearOnboardingStep();
        // The account is now set up: the auth gate in the root layout takes it from here.
        await reload();
      }}
      // A dietitian goes back from the first question to choosing between their practice and their
      // own tracking. Anyone else has no back there, so a stray tap cannot sign them out: they
      // are offered signing out on its own, asked about first.
      onExit={user?.isDietitian ? () => router.replace('/mode') : undefined}
      onSignOut={signOut}
      onStepChange={noteStep}
      // Kept as soon as it is chosen, so nobody else can take it before the last question.
      onClaimUsername={username => updateProfile.mutateAsync({ username })}
    />
  );
}
