import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { OnboardingFlow } from '@/components/OnboardingFlow';
import { useClientActions } from '@/hooks/dietitian';
import { toast } from '@/lib/toast';

/** Back to where the dietitian came from, or to her clients when this was opened in place of another screen. */
function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/(dietitian)');
}

/**
 * The first-run questions answered by a dietitian for a client, so the client lands on their
 * home page the first time they sign in. The questions themselves are in OnboardingFlow.
 */
export default function OnboardClient() {
  const { clientId, name } = useLocalSearchParams<{ clientId: string; name?: string }>();
  const { onboard } = useClientActions();
  const save = onboard.mutateAsync;
  const shown = name?.trim() || 'your client';

  return (
    <OnboardingFlow
      forClient={{ id: clientId, name: shown }}
      onSubmit={async input => {
        await save({ clientId, input });
        toast(name?.trim() ? `${name.trim()} is all set up` : 'Profile set up');
        leave();
      }}
      onExit={leave}
    />
  );
}
