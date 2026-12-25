import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import type { ReferralPreview } from '@/api/dietitianTypes';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { ReferralConsent } from '@/components/ReferralConsent';
import { Screen } from '@/components/Screen';
import { Card, InlineError, Loading } from '@/components/ui';
import { useReferralLookup } from '@/hooks/dietitian';
import { clearPendingReferral, setPendingReferral } from '@/lib/referral';

/**
 * Where a dietitian's referral link opens: getfit360://join/<code>, or the https link once the
 * app is built for its host. Someone not yet signed in or set up has the code kept for later
 * (the auth gate moves them on from here); everyone else sees who the code belongs to and agrees.
 */
export default function Join() {
  const params = useLocalSearchParams<{ code: string; source?: string }>();
  const code = String(params.code ?? '');
  const source = params.source === 'qr' ? 'qr' : 'link';
  const { status } = useAuth();
  // Kept while drawing, before the auth gate can move a signed-out person away from here.
  useState(() => code && setPendingReferral(code));

  const lookup = useReferralLookup();
  const [preview, setPreview] = useState<ReferralPreview | null>(null);
  const ready = status === 'ready';
  const { mutate } = lookup;

  useEffect(() => {
    if (ready && code) mutate(code, { onSuccess: setPreview });
  }, [ready, code, mutate]);

  function leave() {
    clearPendingReferral();
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }

  return (
    <Screen nav="close" onNav={leave} title="Connect with your dietitian">
      {code && !preview && (!ready || lookup.isIdle || lookup.isPending) ? (
        <Loading shape="detail" />
      ) : preview ? (
        <Card>
          <ReferralConsent preview={preview} source={source} onDone={leave} onCancel={leave} />
        </Card>
      ) : (
        <Card style={{ gap: 12 }}>
          <InlineError error={lookup.error ?? 'This link has no code in it.'} />
          <Button title="Close" variant="secondary" onPress={leave} />
        </Card>
      )}
    </Screen>
  );
}
